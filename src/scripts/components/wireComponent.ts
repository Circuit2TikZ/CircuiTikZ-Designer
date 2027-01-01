import * as SVG from "@svgdotjs/svg.js"
import { CanvasController, defaultStroke, MainController, type SnappingInfo, SnapPoint } from "../internal"
import type { PlacedTip } from "../model/features/arrowTips"
import { drawnStroke, strokeWidthOf } from "../model/features/stroke"
import * as path from "../model/geometry/segmentPath"
import { sub, type Vector } from "../model/values"
import { type Wire, wireKind, type WireLayout } from "../model/kinds/wire"
import { lineRectIntersection, pointInsideRect, selectedBoxWidth, selectionSize } from "../utils/selectionHelper"
import { MultiPointComponent } from "./multiPointComponent"

const isStraight = (ev?: Event) => {
	const { ctrlKey, metaKey } = (ev ?? {}) as MouseEvent
	return Boolean(ctrlKey || (MainController.instance.isMac && metaKey))
}

/** The direction in which a segment starts: one coordinate is 1 or -1, the other one 0 */
type StartDirection = Vector

/** Changes the direction if the mouse crossed the axis through the start of the segment, across its direction */
function followMouse(toMouse: Vector, last: StartDirection): StartDirection {
	if (toMouse.y !== 0 && toMouse.x * last.x < 0) {
		return { x: 0, y: Math.sign(toMouse.y) }
	}
	if (toMouse.x !== 0 && toMouse.y * last.y < 0) {
		return { x: Math.sign(toMouse.x), y: 0 }
	}
	return last
}

/** An arrow tip on the canvas. It is only created again if it is another one. */
class TipElement {
	private key: string | undefined
	public element: SVG.G | null = null

	/** @returns whether there is another element now */
	public show(tip: PlacedTip | null, color: string, opacity: number): boolean {
		const isNew = tip?.key !== this.key
		if (isNew) {
			this.key = tip?.key
			this.element?.remove()
			this.element = tip && CanvasController.instance.canvas.group()
			const drawing = tip ? [...document.getElementById(tip.key).children] : []
			this.element?.node.append(...drawing.map((child) => child.cloneNode(true)))
		}
		if (tip) {
			const { at, rotation, scale, origin, strokeWidth } = tip
			this.element.stroke({ color, opacity }).fill({ color, opacity })
			this.element.transform(
				new SVG.Matrix({ translate: [at.x, at.y], rotate: rotation, scale: [scale, scale] }).multiply(
					new SVG.Matrix({ translate: [origin.x, origin.y] })
				)
			)
			this.element.attr("stroke-width", strokeWidth)
		}
		return isNew
	}
}

/** A wire from `model/kinds/wire.ts` on the canvas */
export class WireComponent extends MultiPointComponent<Wire> {
	private layout: WireLayout
	private readonly wire: SVG.Path
	/** Wider than the wire, to grab it */
	private readonly dragWire: SVG.Path
	private readonly startTip = new TipElement()
	private readonly endTip = new TipElement()

	/** In which direction each segment starts, while the wire has handles */
	private startDirections: StartDirection[] = []
	/** The same for the segment that is placed at the moment */
	private placingDirection: StartDirection = { x: 1, y: 0 }

	/**
	 * @param onlyStraight whether all segments are straight when it is placed
	 * @param hasArrow whether it gets an arrow tip at its end
	 */
	constructor(
		private readonly onlyStraight = false,
		private readonly hasArrow = false
	) {
		super()
		this.displayName = "Wire"
		this.data = wireKind.create(hasArrow ? "latex" : "none")

		const { canvas } = CanvasController.instance
		this.wire = canvas.path()
		this.wire.fill("none")
		this.dragWire = canvas.path()
		this.dragWire.attr({ "fill": "none", "stroke": "transparent", "stroke-width": selectionSize })
		this.visualization.add(this.wire)
		this.visualization.add(this.dragWire)
		this.layout = wireKind.layout(this.data)
	}

	protected createRows() {
		return wireKind.rows(this.data)
	}

	protected redraw(): void {
		this.layout = wireKind.layout(this.data)
		const { pathData, startTip, endTip, box } = this.layout
		const { stroke } = this.data
		const color = stroke.color ?? defaultStroke

		this.wire.stroke({ color, ...drawnStroke(this.data) })
		const areNew = [
			this.startTip.show(startTip, color, stroke.opacity),
			this.endTip.show(endTip, color, stroke.opacity),
		]
		if (areNew.includes(true)) {
			// always in the same order
			for (const { element } of [this.startTip, this.endTip]) {
				if (element) {
					this.visualization.add(element)
				}
			}
		}
		this.wire.plot(pathData)
		this.dragWire.plot(pathData)
		this.updateSnapPoints()
		this.updatePoints(box)
	}

	private updateSnapPoints() {
		const { corners } = this.layout
		if (this.snappingPoints.length === corners.length) {
			corners.forEach((corner, i) => this.snappingPoints[i].updateRelPosition(new SVG.Point(corner)))
			return
		}
		this.snappingPoints = corners.map((corner, i) => {
			const name =
				i === 0 ? "START"
				: i === corners.length - 1 ? "END"
				: ""
			return new SnapPoint(this, name, new SVG.Point(corner))
		})
	}

	public getSnappingInfo(): SnappingInfo {
		if (this.finishedPlacing) {
			return { trackedSnappingPoints: this.snappingPoints, additionalSnappingPoints: [] }
		}
		return {
			trackedSnappingPoints: [],
			additionalSnappingPoints: this.isStarted ? [new SnapPoint(this, "center", new SVG.Point())] : [],
		}
	}

	protected recalculateSelectionVisuals(): void {
		const width = strokeWidthOf(this.data)
		const { x, y, w, h } = this.bbox
		let box = new SVG.Box(x - width / 2, y - width / 2, w + width, h + width)
		for (const { element } of [this.startTip, this.endTip]) {
			if (element) {
				box = box.merge(element.bbox().transform(new SVG.Matrix(element.transform())))
			}
		}
		this.selectionElement?.size(box.width + selectedBoxWidth, box.height + selectedBoxWidth).center(box.cx, box.cy)
	}

	// Its geometry

	protected get points() {
		return path.pointsOf(this.data)
	}
	protected startAt(start: Vector) {
		this.move({ start, segments: [] })
	}
	protected addPoint(to: Vector) {
		this.placingDirection = { x: 1, y: 0 }
		this.move({ segments: [...this.data.segments, { type: "-|", to }] })
	}
	protected removeLastPoint() {
		this.data = { ...this.data, segments: this.data.segments.slice(0, -1) }
	}

	/** The segments at the point follow the mouse. They are straight while Control is pressed. */
	protected movePointTo(index: number, to: Vector, ev?: Event) {
		const points = this.points
		const typeOf = ({ x }: StartDirection): path.SegmentType =>
			this.onlyStraight || isStraight(ev) ? "--"
			: x !== 0 ? "-|"
			: "|-"
		const types: Record<number, path.SegmentType> = {}
		if (!this.finishedPlacing) {
			this.placingDirection = followMouse(sub(to, points[index - 1]), this.placingDirection)
			types[index - 1] = typeOf(this.placingDirection)
		} else if (isStraight(ev)) {
			types[index - 1] = "--"
			types[index] = "--"
		} else {
			const directions = this.startDirections
			if (index > 0) {
				directions[index - 1] = followMouse(sub(to, points[index - 1]), directions[index - 1])
				types[index - 1] = typeOf(directions[index - 1])
			}
			if (index < points.length - 1) {
				// this one ends where the next point is, so it starts across the direction seen from there
				const fromNext = sub(to, points[index + 1])
				directions[index] = followMouse(fromNext, directions[index])
				types[index] = typeOf(directions[index].x !== 0 ? { x: 0, y: fromNext.y } : { x: fromNext.x, y: 0 })
			}
		}
		this.move(path.withTypes(path.movePoint(this.data, index, to), types))
	}

	protected prepareHandles() {
		const points = this.points
		this.startDirections = this.data.segments.map(({ type }, i) => {
			const { x, y } = sub(points[i + 1], points[i])
			return type === "|-" ? { x: 0, y: Math.sign(y) } : { x: Math.sign(x), y: 0 }
		})
	}

	public moveRel(delta: SVG.Point): void {
		this.move(path.moveBy(this.data, delta))
	}

	public rotate(angleDeg: number): void {
		this.change(path.rotateBy(this.data, angleDeg))
		this.prepareHandles()
	}

	public flip(horizontal: boolean): void {
		this.change(path.flip(this.data, horizontal))
		this.prepareHandles()
	}

	/** Whether the selection touches one of the lines */
	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		const { corners } = this.layout
		return corners.slice(1).some(
			(to, i) =>
				pointInsideRect(new SVG.Point(corners[i]), selectionRectangle) ||
				lineRectIntersection(
					[
						[corners[i].x, corners[i].y],
						[to.x, to.y],
					],
					selectionRectangle
				)
		)
	}

	public copyForPlacement(): WireComponent {
		return new WireComponent(this.onlyStraight, this.hasArrow)
	}

	public toTikzString(): string {
		return wireKind.tikz(this.data)
	}
}
