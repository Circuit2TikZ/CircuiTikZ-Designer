import * as SVG from "@svgdotjs/svg.js"
import type { Canvas } from "../canvas"
import { type SnappingInfo } from "../snapping/snapPoint"
import { type Unknown, unknownKind } from "../../model/kinds/unknown"
import { ComponentView } from "./componentView"

const boxSize = 40

/** A component of a save file that this version of the app can't show, from `model/kinds/unknown.ts`: only a box */
export class UnknownView extends ComponentView<Unknown> {
	constructor(canvas: Canvas, data: Unknown) {
		super(canvas, data)
		this.snappingPoints = []

		const { svg } = canvas
		this.componentVisualization = svg.group()
		this.componentVisualization.add(
			svg
				.rect(boxSize, boxSize)
				.center(0, 0)
				.fill("transparent")
				.stroke({ color: "var(--canvas-problem)", width: 1, dasharray: "3, 3" })
		)
		this.componentVisualization.add(
			svg
				.plain("?")
				.font({ size: 24, anchor: "middle" })
				.attr({ "x": 0, "y": 0, "dominant-baseline": "central" })
				.fill("var(--canvas-problem)")
		)
		this.visualization.add(this.componentVisualization)
		this.redraw()
	}

	protected redraw(): void {
		this.position = new SVG.Point(unknownKind.positionOf(this.data))
		const matrix = this.getTransformMatrix()
		this.visualization.transform(matrix)
		this._bbox = new SVG.Box(-boxSize / 2, -boxSize / 2, boxSize, boxSize).transform(matrix)
		this.recalculateSelectionVisuals()
	}

	protected recalculateSelectionVisuals(): void {
		this.selectionElement?.size(this.bbox.w, this.bbox.h).center(this.bbox.cx, this.bbox.cy)
	}

	public getTransformMatrix(): SVG.Matrix {
		return new SVG.Matrix({ translate: [this.position.x, this.position.y] })
	}

	protected recalculateResizePoints(): void {}

	public getSnappingInfo(): SnappingInfo {
		return { trackedSnappingPoints: [], additionalSnappingPoints: [] }
	}

	/** The box is only for the canvas */
	public toSVG(): SVG.Element {
		return new SVG.G()
	}
	public placeMove(pos: SVG.Point, ev?: Event): void {}
	public placeStep(pos: SVG.Point, ev?: Event): boolean {
		return true
	}
	public placeFinish(): void {}
}
