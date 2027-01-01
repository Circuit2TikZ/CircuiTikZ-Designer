import * as SVG from "@svgdotjs/svg.js"
import { CanvasController, defaultStroke, type SnappingInfo, SnapPoint } from "../internal"
import { DIRECTIONS } from "../model/directions"
import { drawnStroke, strokeWidthOf } from "../model/features/stroke"
import * as corners from "../model/geometry/corners"
import { type Polygon, polygonKind, type PolygonLayout } from "../model/kinds/polygon"
import type { Vector } from "../model/values"
import { lineRectIntersection, selectedBoxWidth } from "../utils/selectionHelper"
import { isSquare, onDiagonal, plain } from "./boxComponent"
import { MultiPointComponent } from "./multiPointComponent"
import { NodeLabelElement } from "./nodeLabelElement"

/** A polygon from `model/kinds/polygon.ts` on the canvas */
export class PolygonComponent extends MultiPointComponent<Polygon> {
	declare public componentVisualization: SVG.Path
	declare protected dragElement: SVG.Path
	private layout: PolygonLayout
	private readonly label = new NodeLabelElement(this.visualization)

	public constructor() {
		super()
		this.displayName = "Polygon"
		this.data = polygonKind.create()

		const { canvas } = CanvasController.instance
		canvas.add(this.visualization)
		this.componentVisualization = canvas.path()
		this.dragElement = canvas.path()
		this.dragElement.attr({ fill: "transparent", stroke: "none" })
		this.visualization.add(this.componentVisualization)
		this.visualization.add(this.dragElement)
	}

	protected createRows() {
		return polygonKind.rows(this.data)
	}

	protected redraw(): void {
		const { stroke, fill } = this.data
		this.layout = polygonKind.layout(this.data)
		const { pathData, box, label } = this.layout
		this.dragElement.plot(pathData)
		this.componentVisualization.plot(pathData)
		this.componentVisualization.stroke({ color: stroke.color ?? defaultStroke, ...drawnStroke(this.data) })
		this.componentVisualization.fill({ color: fill.color ?? "none", opacity: fill.opacity })
		this.updatePoints(box)
		this.label.show(this.data, label)
	}

	/** The anchors of its box, its corners and the middles of its lines */
	public recalculateSnappingPoints(): void {
		const half = new SVG.Point(this.bbox.w, this.bbox.h).div(2)
		const points = this.data.points.map((point) => new SVG.Point(point))
		const positions = [
			...DIRECTIONS.map(({ name, direction }) => ({
				name,
				at: this.position.add(half.mul(new SVG.Point(direction))),
			})),
			...points.flatMap((point, i) => [
				{ name: "", at: point },
				{ name: "", at: point.add(points[(i + 1) % points.length]).div(2) },
			]),
		]
		if (this.snappingPoints.length === positions.length) {
			positions.forEach(({ at }, i) => this.snappingPoints[i].updateRelPosition(at))
			super.recalculateSnappingPoints()
		} else {
			this.snappingPoints.forEach((point) => point.show(false))
			this.snappingPoints = positions.map(({ name, at }) => new SnapPoint(this, name, at))
		}
	}

	public getSnappingInfo(): SnappingInfo {
		return { trackedSnappingPoints: this.snappingPoints, additionalSnappingPoints: [] }
	}

	protected recalculateSelectionVisuals(): void {
		const added = selectedBoxWidth + strokeWidthOf(this.data) + 2
		this.selectionElement?.size(this.bbox.w + added, this.bbox.h + added).center(this.position.x, this.position.y)
	}

	// Its geometry

	protected get points() {
		return this.data.points
	}
	protected startAt(point: Vector) {
		this.move({ points: [point] })
	}
	protected addPoint(point: Vector) {
		this.move({ points: [...this.data.points, point] })
	}
	protected removeLastPoint() {
		this.data = { ...this.data, points: this.data.points.slice(0, -1) }
	}
	protected movePointTo(index: number, to: Vector) {
		this.move(corners.movePoint(this.data, index, to))
	}

	/** With Control, the new line is diagonal */
	public placeMove(pos: SVG.Point, ev?: Event): void {
		const previous = this.data.points.at(-2)
		if (this.isStarted && previous && isSquare(ev)) {
			this.movePointTo(this.data.points.length - 1, plain(onDiagonal(pos, new SVG.Point(previous))))
		} else {
			super.placeMove(pos, ev)
		}
	}

	public moveRel(delta: SVG.Point): void {
		this.move(corners.moveBy(this.data, delta))
	}

	public rotate(angleDeg: number): void {
		this.change(corners.rotateBy(this.data, angleDeg))
	}

	public flip(horizontal: boolean): void {
		this.change(corners.flip(this.data, horizontal))
	}

	/** Whether the selection touches one of the lines */
	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		const { points } = this.data
		return points.some(({ x, y }, i) => {
			const next = points[(i + 1) % points.length]
			return lineRectIntersection(
				[
					[x, y],
					[next.x, next.y],
				],
				selectionRectangle
			)
		})
	}

	public copyForPlacement(): PolygonComponent {
		return new PolygonComponent()
	}

	public toTikzString(): string {
		return polygonKind.tikz(this.data, this.layout)
	}
}
