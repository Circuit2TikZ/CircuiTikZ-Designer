import * as SVG from "@svgdotjs/svg.js"
import type { Canvas } from "../canvas"
import { defaultStroke } from "../../model/color"
import { SnapPoint } from "../snapping/snapPoint"
import { PX } from "../../ctikz/svg"
import { lineWidthOf } from "../../model/features/lineWidth"
import { middleOf } from "../../model/geometry/twoPoints"
import type { PathSymbol, PathSymbolLayout } from "../../model/kinds/pathSymbol"
import { lineRectIntersection, pointInsideRect, selectedBoxWidth, selectionSize } from "../selectionHelper"
import { createDrawingIdPrefix, pathPalette, renderDrawing, setColorVariable } from "../symbolDrawing"
import { PathTextsElements } from "./pathTextsElements"
import { TwoPointView } from "./twoPointView"

/** A path symbol from `model/kinds/pathSymbol.ts` on the canvas */
export class PathSymbolView extends TwoPointView<PathSymbol> {
	private layout: PathSymbolLayout
	private matrix: SVG.Matrix
	private readonly idPrefix = createDrawingIdPrefix()

	private readonly leads: SVG.Line[]
	/** Wider than the leads, to grab them */
	private readonly dragLeads: SVG.Line[]
	private readonly selectionLeads: SVG.Line[]
	private readonly selectionRect: SVG.Rect
	private readonly texts = new PathTextsElements(this.visualization)

	constructor(canvas: Canvas, data: PathSymbol) {
		super(canvas, data)

		const { svg } = canvas
		const createLines = (stroke: SVG.StrokeData) => [0, 1].map(() => svg.line().fill("none").stroke(stroke))
		this.componentVisualization = svg.group()
		this.leads = createLines({ color: defaultStroke })
		this.dragLeads = createLines({ width: selectionSize, color: "transparent" })
		for (const element of [this.componentVisualization, ...this.leads, ...this.dragLeads]) {
			this.visualization.add(element)
		}
		this.visualization.hide()

		this.selectionElement.remove()
		this.selectionElement = svg.group()
		this.selectionRect = svg.rect(0, 0).fill("none")
		this.selectionLeads = [0, 1].map(() => svg.line().fill("none"))
		for (const element of [this.selectionRect, ...this.selectionLeads]) {
			this.selectionElement.add(element)
		}
		this.selectionElement.hide()

		this.redraw()
	}

	/** From the coordinates of the drawing to world coordinates */
	public getTransformMatrix(): SVG.Matrix {
		return this.matrix
	}

	protected redraw(): void {
		const previous = this.layout
		const layout = this.canvas.editor.layouts.of(this.data)
		this.layout = layout
		this.matrix = new SVG.Matrix(layout.matrix)
		this.position = new SVG.Point(middleOf(this.data))

		if (layout.drawing !== previous?.drawing) {
			const { mid, size } = layout.geometry
			const box = new SVG.Box(0, 0, size.x, size.y)
			renderDrawing(
				this.componentVisualization,
				layout.drawing,
				pathPalette,
				new SVG.Point(mid),
				box,
				this.idPrefix
			)
			this.createSnapPoints()
		}
		this.componentVisualization.transform(this.matrix)

		layout.leads.forEach(([from, to], i) => {
			this.leads[i].stroke({ width: lineWidthOf(this.data) * PX })
			for (const line of [this.leads[i], this.selectionLeads[i], this.dragLeads[i]]) {
				line.plot(from.x, from.y, to.x, to.y)
			}
		})
		this.recalculateResizePoints()
		this.texts.show(this.data, layout)
		// see WithSymbolColors
		setColorVariable(this.componentVisualization, "--stroke-color", this.data.drawColor)
		setColorVariable(this.componentVisualization, "--fill-color", this.data.fillColor)

		this._bbox = this.visualization.bbox()
		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints()
	}

	/** First the two ends, then the pins */
	private createSnapPoints() {
		const { pins, mid } = this.layout.geometry
		const pinPoints = this.snappingPoints?.slice(2)
		const positions = pins.map(({ point }) => new SVG.Point(point).add(new SVG.Point(mid)))
		if (pinPoints?.length === pins.length && pins.every(({ name }, i) => name === pinPoints[i].anchorName)) {
			// The same objects as long as it has the same pins: a drag or a group keeps the ones it started with
			positions.forEach((position, i) => pinPoints[i].updateRelPosition(position))
		} else {
			this.snappingPoints = [
				...this.createEndSnapPoints(),
				...pins.map(({ name }, i) => new SnapPoint(this, name, positions[i])),
			]
		}
	}

	protected recalculateSelectionVisuals(): void {
		// not the bounding box of the element, which is wrong in Safari
		const { x, y } = this.layout.geometry.size
		this.selectionRect
			.center(x / 2, y / 2)
			.size(x + selectedBoxWidth, y + selectedBoxWidth)
			.transform(this.matrix)
	}

	public load(data: PathSymbol): void {
		// first, what is hidden has no size
		this.visualization.show()
		super.load(data)
	}

	/** Whether the selection touches a lead or the box of the symbol, or is inside of the box */
	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		if (this.leads.some((lead) => lineRectIntersection(lead, selectionRectangle))) {
			return true
		}
		const { x, y } = this.layout.geometry.size
		const corners = [
			[0, 0],
			[x, 0],
			[x, y],
			[0, y],
		].map(([x, y]) => new SVG.Point(x, y).transform(this.matrix))
		if (corners.every((corner) => pointInsideRect(corner, selectionRectangle))) {
			return true
		}
		const middle = new SVG.Point(selectionRectangle.cx, selectionRectangle.cy)
		let isInside = true
		for (const [i, p1] of corners.entries()) {
			const p2 = corners[(i + 1) % corners.length]
			const edge: [[number, number], [number, number]] = [
				[p1.x, p1.y],
				[p2.x, p2.y],
			]
			if (lineRectIntersection(edge, selectionRectangle)) {
				return true
			}
			isInside &&= p2.sub(p1).rotate(-90).dot(middle.sub(p1)) > 0
		}
		return isInside
	}
}
