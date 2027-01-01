import * as SVG from "@svgdotjs/svg.js"
import { CanvasController, type CircuitComponent, type SnappingInfo } from "../internal"
import { type Unknown, unknownKind } from "../model/kinds/unknown"
import { ModelComponent } from "./modelComponent"

const boxSize = 40

/** A component of a save file that this version of the app can't show, from `model/kinds/unknown.ts`: only a box */
export class UnknownComponent extends ModelComponent<Unknown> {
	constructor(data: Unknown) {
		super()
		this.data = data
		this.displayName = data.error ? "Component with an error" : "Unknown component"
		this.snappingPoints = []

		const canvas = CanvasController.instance.canvas
		this.componentVisualization = canvas.group()
		this.componentVisualization.add(
			canvas
				.rect(boxSize, boxSize)
				.center(0, 0)
				.fill("transparent")
				.stroke({ color: "var(--bs-danger)", width: 1, dasharray: "3, 3" })
		)
		this.componentVisualization.add(
			canvas
				.plain("?")
				.font({ size: 24, anchor: "middle" })
				.attr({ "x": 0, "y": 0, "dominant-baseline": "central" })
				.fill("var(--bs-danger)")
		)
		this.visualization.add(this.componentVisualization)
		this.redraw()
	}

	public get unknownName(): string {
		return unknownKind.nameOf(this.data)
	}
	/** Why it couldn't be loaded, if its type is known */
	public get error(): string | null {
		return this.data.error
	}

	protected createRows() {
		return unknownKind.rows(this.data)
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

	public moveTo(position: SVG.Point): void {
		this.moveRel(position.sub(this.position))
	}

	public moveRel(delta: SVG.Point): void {
		this.move(unknownKind.moveBy(this.data, { x: delta.x, y: delta.y }))
	}

	// It isn't known what these would change
	public rotate(angleDeg: number): void {}
	public flip(horizontalAxis: boolean): void {}
	protected recalculateResizePoints(): void {}
	public updateTheme(): void {}

	public getSnappingInfo(): SnappingInfo {
		return { trackedSnappingPoints: [], additionalSnappingPoints: [] }
	}

	public toTikzString(): string {
		return unknownKind.tikz(this.data)
	}

	/** The box is only for the canvas */
	public toSVG(): SVG.Element {
		return new SVG.G()
	}

	// It can't be placed
	public copyForPlacement(): CircuitComponent {
		return null
	}
	public placeMove(pos: SVG.Point, ev?: Event): void {}
	public placeStep(pos: SVG.Point, ev?: Event): boolean {
		return true
	}
	public placeFinish(): void {}
}
