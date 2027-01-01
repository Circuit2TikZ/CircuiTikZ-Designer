import * as SVG from "@svgdotjs/svg.js"
import { CanvasController } from "../internal"
import { PX } from "../ctikz/svg"
import { lineWidthOf } from "../model/features/lineWidth"
import { directionOf, flip, middleOf } from "../model/geometry/twoPoints"
import { type PathLine, pathLineKinds } from "../model/kinds/pathLine"
import type { PathTexts } from "../model/kinds/pathTexts"
import { lineRectIntersection, selectionSize } from "../utils/selectionHelper"
import { setColorVariable } from "../utils/symbolDrawing"
import { currentSurroundings } from "./modelComponent"
import { PathTextsElements } from "./pathTextsElements"
import { TwoPointComponent } from "./twoPointComponent"

const lines = {
	short: { name: "Short", color: "var(--stroke-color)" },
	open: { name: "Open", color: "none" },
}

/** A short or an open from `model/kinds/pathLine.ts` on the canvas. PathSymbolComponent creates the saved ones. */
export class PathLineComponent extends TwoPointComponent<PathLine> {
	declare public componentVisualization: SVG.Line
	private readonly kind: (typeof pathLineKinds)["short"]
	private layout: PathTexts
	private readonly selectionLine: SVG.Line
	/** Wider than the line, to grab it */
	private readonly dragLine: SVG.Line
	private readonly texts = new PathTextsElements(this.visualization)

	constructor(private readonly style: PathLine["symbol"]) {
		super()
		this.kind = pathLineKinds[style]
		const { name, color } = lines[style]
		this.displayName = name
		const origin = { x: 0, y: 0 }
		this.data = this.kind.create([origin, origin])

		const { canvas } = CanvasController.instance
		this.componentVisualization = canvas.line().fill("none").stroke({ color })
		this.dragLine = canvas.line().fill("none").stroke({ width: selectionSize, color: "transparent" })
		this.visualization.add(this.componentVisualization)
		this.visualization.add(this.dragLine)
		this.visualization.hide()

		this.selectionElement.remove()
		this.selectionLine = canvas.line().fill("none")
		this.selectionElement = canvas.group().add(this.selectionLine).hide()

		this.snappingPoints = this.createEndSnapPoints()
		this.redraw()
	}

	protected createRows(isTaken: (name: string) => boolean) {
		return this.kind.rows(this.data, this.layout, isTaken)
	}

	/** From the coordinates with the middle of the path as the origin */
	public getTransformMatrix(): SVG.Matrix {
		const { x, y } = this.position
		return new SVG.Matrix({ rotate: -directionOf(this.data), translate: [x, y] })
	}

	protected redraw(): void {
		this.layout = this.kind.layout(this.data, currentSurroundings(), this.layout)
		this.position = new SVG.Point(middleOf(this.data))

		const [start, end] = this.data.points
		this.componentVisualization.stroke({ width: lineWidthOf(this.data) * PX })
		for (const line of [this.componentVisualization, this.selectionLine, this.dragLine]) {
			line.plot(start.x, start.y, end.x, end.y)
		}
		this.recalculateResizePoints()
		this.texts.show(this.data, this.layout)
		setColorVariable(this.componentVisualization, "--stroke-color", this.data.drawColor)

		this._bbox = this.visualization.bbox()
		this.recalculateSnappingPoints()
	}

	/** They are the line, which is always up to date */
	protected recalculateSelectionVisuals(): void {}

	public flip(horizontal: boolean): void {
		this.change(flip(this.data, horizontal))
	}

	public copyForPlacement(): PathLineComponent {
		return new PathLineComponent(this.style)
	}

	/** Colors are CSS variables, which change with the theme. The global defaults change the poles. */
	public updateTheme(): void {
		this.update()
	}

	public load(data: PathLine): void {
		super.load(data)
		this.visualization.show()
	}

	public toTikzString(): string {
		return this.kind.tikz(this.data, this.layout)
	}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		return lineRectIntersection(this.componentVisualization, selectionRectangle)
	}
}
