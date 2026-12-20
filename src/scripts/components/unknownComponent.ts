import * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	CircuitComponent,
	ComponentSaveObject,
	InfoProperty,
	PropertyCategories,
	SectionHeaderProperty,
	SnappingInfo,
} from "../internal"

type Vector = { x: number; y: number }

/** The fields with positions that the components have */
type PositionedSaveObject = ComponentSaveObject & { id?: string; position?: Vector; points?: Vector[] }

const boxSize = 40

/**
 * Stands for a component of a save file that this version of the app doesn't know. It is only a box on the canvas, but
 * it keeps the save object, so the component isn't lost when the circuit is saved again.
 */
export class UnknownComponent extends CircuitComponent {
	private readonly saveObject: PositionedSaveObject
	public readonly unknownName: string

	/**
	 * @param error why the component couldn't be loaded, if its type is known
	 */
	constructor(
		saveObject: ComponentSaveObject,
		public readonly error?: string
	) {
		super()
		// a copy without the selection, which undo states have
		const { selected, ...content } = saveObject
		this.saveObject = JSON.parse(JSON.stringify(content))
		this.unknownName = String(this.saveObject.id ?? this.saveObject.type)
		this.displayName = error ? "Component with an error" : "Unknown component"
		this.snappingPoints = []

		const points = this.saveObject.position ? [this.saveObject.position] : (this.saveObject.points ?? [])
		if (points.length > 0) {
			const sum = points.reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y }))
			this.position = new SVG.Point(sum.x / points.length, sum.y / points.length)
		}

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

		this.properties.add(PropertyCategories.info, new SectionHeaderProperty("Info"))
		this.properties.add(PropertyCategories.info, new InfoProperty("ID", this.unknownName))
		if (error) {
			this.properties.add(PropertyCategories.info, new InfoProperty("Error", error))
		}
		this.update()
	}

	public update(): void {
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
		this.position = this.position.add(delta)
		const points = [this.saveObject.position, ...(this.saveObject.points ?? [])]
		for (const point of points.filter((point) => point)) {
			point.x += delta.x
			point.y += delta.y
		}
		this.update()
	}

	// It isn't known what these would change
	public rotate(angleDeg: number): void {}
	public flip(horizontalAxis: boolean): void {}
	public resizable(resize: boolean): void {}
	protected recalculateResizePoints(): void {}
	public updateTheme(): void {}

	public getSnappingInfo(): SnappingInfo {
		return { trackedSnappingPoints: [], additionalSnappingPoints: [] }
	}

	public toJson(): ComponentSaveObject {
		return JSON.parse(JSON.stringify(this.saveObject))
	}

	public toTikzString(): string {
		return (
			(this.error ? "% component with an error: " : "% unknown component: ") +
			this.unknownName.replace(/\s+/g, " ")
		)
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
