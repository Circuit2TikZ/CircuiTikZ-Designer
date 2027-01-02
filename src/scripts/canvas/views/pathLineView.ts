import * as SVG from "@svgdotjs/svg.js"
import type { Canvas } from "../canvas"
import { PX } from "../../ctikz/svg"
import { lineWidthOf } from "../../model/features/lineWidth"
import { directionOf, middleOf } from "../../model/geometry/twoPoints"
import type { PathLine } from "../../model/kinds/pathLine"
import type { PathTexts } from "../../model/kinds/pathTexts"
import { lineRectIntersection, selectionSize } from "../selectionHelper"
import { setColorVariable } from "../symbolDrawing"
import { PathTextsElements } from "./pathTextsElements"
import { TwoPointView } from "./twoPointView"

const lineColors = { short: "var(--stroke-color)", open: "none" }

/** A short or an open from `model/kinds/pathLine.ts` on the canvas. */
export class PathLineView extends TwoPointView<PathLine> {
	declare public componentVisualization: SVG.Line
	private layout: PathTexts
	private readonly selectionLine: SVG.Line
	/** Wider than the line, to grab it */
	private readonly dragLine: SVG.Line
	private readonly texts = new PathTextsElements(this.visualization)

	constructor(canvas: Canvas, data: PathLine) {
		super(canvas, data)

		const { svg } = canvas
		this.componentVisualization = svg.line().fill("none").stroke({ color: lineColors[data.symbol] })
		this.dragLine = svg.line().fill("none").stroke({ width: selectionSize, color: "transparent" })
		this.visualization.add(this.componentVisualization)
		this.visualization.add(this.dragLine)
		this.visualization.hide()

		this.selectionElement.remove()
		this.selectionLine = svg.line().fill("none")
		this.selectionElement = canvas.marks.group().add(this.selectionLine).hide()

		this.snappingPoints = this.createEndSnapPoints()
		this.redraw()
	}

	/** From the coordinates with the middle of the path as the origin */
	public getTransformMatrix(): SVG.Matrix {
		const { x, y } = this.position
		return new SVG.Matrix({ rotate: -directionOf(this.data), translate: [x, y] })
	}

	protected redraw(): void {
		this.layout = this.canvas.editor.layouts.of(this.data)
		this.position = new SVG.Point(middleOf(this.data))

		const [start, end] = this.data.points
		this.componentVisualization.stroke({ width: lineWidthOf(this.data) * PX })
		for (const line of [this.componentVisualization, this.selectionLine, this.dragLine]) {
			line.plot(start.x, start.y, end.x, end.y)
		}
		this.recalculateResizePoints()
		this.texts.show(this.data, this.layout)
		setColorVariable(this.componentVisualization, "--stroke-color", this.data.drawColor)

		this._bbox = null
		this.recalculateSnappingPoints()
	}

	/** They are the line, which is always up to date */
	protected recalculateSelectionVisuals(): void {}

	public load(data: PathLine): void {
		// first, what is hidden has no size
		this.visualization.show()
		super.load(data)
	}

	public get corners() {
		return [...this.data.points]
	}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		return lineRectIntersection(this.componentVisualization, selectionRectangle)
	}
}
