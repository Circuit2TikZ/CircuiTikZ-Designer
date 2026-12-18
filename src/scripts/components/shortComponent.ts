import * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	SnapPoint,
	SnapDragHandler,
	SnappingInfo,
	SliderProperty,
	SectionHeaderProperty,
	defaultStroke,
	SelectionController,
	PathComponent,
	ChoiceProperty,
	PathSaveObject,
	PathLabelable,
	InfoProperty,
	CircuitComponent,
	PropertyCategories,
	TikzPathCommand,
	CircuitikzTo,
	buildTikzStringFromPathCommand,
	Currentable,
	EnvironmentVariableController,
	Pole,
	PoleEntry,
	poleChoices,
} from "../internal"
import { createPathPlacer, type PlacedPath } from "../ctikz/annotations"
import { lineRectIntersection, selectionSize } from "../utils/selectionHelper"
import { createPole, movePole, toTikzVector } from "../utils/symbolDrawing"

export type ShortSaveObject = PathSaveObject & {
	poles?: Pole
	scale?: number
}

export class ShortComponent extends Currentable(PathLabelable(PathComponent)) {
	private static jsonID = "short"
	static {
		CircuitComponent.jsonSaveMap.set(ShortComponent.jsonID, ShortComponent)
	}

	declare public componentVisualization: SVG.Line
	private lineSelection: SVG.Line
	private dragline: SVG.Line

	private poleStartElement: SVG.Element
	private poleEndElement: SVG.Element

	private scaleProperty: SliderProperty

	private rotationDeg: number = 0

	private poleStart: ChoiceProperty<PoleEntry>
	private poleEnd: ChoiceProperty<PoleEntry>

	constructor() {
		super()

		this.scaleProperty = new SliderProperty(
			"Scale",
			0.1,
			10,
			0.01,
			new SVG.Number(1),
			true,
			undefined,
			"manipulation:scale"
		)
		this.scaleProperty.addChangeListener((ev) => {
			this.update()
			this.updatePoles()
		})
		this.properties.add(PropertyCategories.manipulation, this.scaleProperty)

		this.properties.add(
			PropertyCategories.options,
			new SectionHeaderProperty("Poles", undefined, "options:poles_header")
		)
		this.poleStart = new ChoiceProperty<PoleEntry>(
			"Start",
			poleChoices,
			poleChoices[0],
			undefined,
			"options:poles_start"
		)
		this.poleEnd = new ChoiceProperty<PoleEntry>("End", poleChoices, poleChoices[0], undefined, "options:poles_end")
		this.poleStart.addChangeListener((ev) => {
			this.updatePoles()
		})
		this.poleEnd.addChangeListener((ev) => {
			this.updatePoles()
		})
		this.properties.add(PropertyCategories.options, this.poleStart)
		this.properties.add(PropertyCategories.options, this.poleEnd)

		this.componentVisualization = CanvasController.instance.canvas
			.line()
			.fill("none")
			.stroke({ color: defaultStroke, width: 0.5 })

		this.displayName = "Short"

		this.dragline = CanvasController.instance.canvas
			.line()
			.fill("none")
			.stroke({ width: selectionSize, color: "transparent" })

		this.selectionElement.remove()
		this.selectionElement = CanvasController.instance.canvas.group()
		this.lineSelection = CanvasController.instance.canvas.line().fill("none")
		this.selectionElement.add(this.lineSelection)

		this.selectionElement.hide()

		this.visualization.add(this.componentVisualization)
		this.visualization.add(this.dragline)
		this.visualization.hide()

		this.addInfo()

		this.snappingPoints = [
			new SnapPoint(this, null, new SVG.Point(0, 0)),
			new SnapPoint(this, null, new SVG.Point(0, 0)),
		]
	}

	protected addInfo() {
		this.properties.add(PropertyCategories.info, new SectionHeaderProperty("Info"))
		this.properties.add(PropertyCategories.info, new InfoProperty("ID", "short"))
	}

	public moveStartTo(position: SVG.Point) {
		this.referencePoints[0] = position
		this.update()
	}

	public moveEndTo(position: SVG.Point) {
		this.referencePoints[1] = position
		this.update()
	}

	public flip(horizontal: boolean): void {
		let newPos1 = new SVG.Point(this.referencePoints[0].x, this.referencePoints[1].y)
		let newPos2 = new SVG.Point(this.referencePoints[1].x, this.referencePoints[0].y)
		if (horizontal) {
			this.referencePoints[0] = newPos1
			this.referencePoints[1] = newPos2
		} else {
			this.referencePoints[0] = newPos2
			this.referencePoints[1] = newPos1
		}

		this.update()
	}

	public recalculateSnappingPoints(): void {
		const inverseTransform = this.getTransformMatrix().inverse()
		this.snappingPoints[0].updateRelPosition(this.referencePoints[0].transform(inverseTransform))
		this.snappingPoints[1].updateRelPosition(this.referencePoints[1].transform(inverseTransform))
		super.recalculateSnappingPoints()
	}

	private updatePoles() {
		this.poleStartElement?.remove()
		this.poleEndElement?.remove()
		this.poleStartElement = null
		this.poleEndElement = null

		if (this.poleStart.value.key != "none") {
			this.poleStartElement = createPole(this.poleStart.value.key, this.scaleProperty.value.value)
			this.visualization.add(this.poleStartElement)
		}

		if (this.poleEnd.value.key != "none") {
			this.poleEndElement = createPole(this.poleEnd.value.key, this.scaleProperty.value.value)
			this.visualization.add(this.poleEndElement)
		}

		this.updatePolePositions()
	}

	private updatePolePositions() {
		if (this.poleStartElement) {
			movePole(this.poleStartElement, this.referencePoints[0], this.scaleProperty.value.value)
		}
		if (this.poleEndElement) {
			movePole(this.poleEndElement, this.referencePoints[1], this.scaleProperty.value.value)
		}
	}

	private readonly placePath = createPathPlacer()

	protected placedPath(): PlacedPath | null {
		return this.placePath("short", [], toTikzVector(this.referencePoints), {
			mirror: false,
			invert: false,
			scale: this.scaleProperty.value.value,
			voltageConvention: EnvironmentVariableController.instance.getGlobalSettings().voltageConvention,
		})
	}

	public getSnappingInfo(): SnappingInfo {
		if (this.finishedPlacing) {
			return {
				trackedSnappingPoints: this.snappingPoints,
				additionalSnappingPoints: [],
			}
		} else {
			return {
				trackedSnappingPoints: [],
				additionalSnappingPoints:
					this.referencePoints.length > 0 ? [new SnapPoint(this, "", new SVG.Point())] : [],
			}
		}
	}

	public update(): void {
		this.position = this.referencePoints[0].add(this.referencePoints[1]).div(2)

		const angle = Math.atan2(
			this.referencePoints[0].y - this.referencePoints[1].y,
			this.referencePoints[1].x - this.referencePoints[0].x
		)
		this.rotationDeg = (angle * 180) / Math.PI

		this.recalculateResizePoints()
		this.componentVisualization.plot(
			this.referencePoints[0].x,
			this.referencePoints[0].y,
			this.referencePoints[1].x,
			this.referencePoints[1].y
		)

		this.lineSelection.plot(
			this.referencePoints[0].x,
			this.referencePoints[0].y,
			this.referencePoints[1].x,
			this.referencePoints[1].y
		)
		this.dragline.plot(
			this.referencePoints[0].x,
			this.referencePoints[0].y,
			this.referencePoints[1].x,
			this.referencePoints[1].y
		)

		this.updatePolePositions()

		this.updatePathLabel()
		this.updateCurrentRender()
		this._bbox = this.visualization.bbox()
		this.referencePosition = this.position.sub(new SVG.Point(this._bbox.x, this._bbox.y))

		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints()
	}

	protected recalculateSelectionVisuals(): void {}

	public viewSelected(show: boolean): void {
		super.viewSelected(show)
		this.resizable(this.isSelected && show && SelectionController.instance.currentlySelectedComponents.length == 1)
	}

	/**
	 * For tikz path symbols, this getTransformMatrix returns the transformation necessary for the symbol from local symbol coodinates to world coordinates
	 */
	public getTransformMatrix(): SVG.Matrix {
		return new SVG.Matrix().lmultiply(
			new SVG.Matrix({
				rotate: -this.rotationDeg,
				translate: [this.position.x, this.position.y],
			})
		)
	}

	public updateTheme() {
		let labelColor = defaultStroke
		if (this.labelColor && this.labelColor.value) {
			labelColor = this.labelColor.value.toString()
		}
		this.labelRendering?.fill(labelColor)
	}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		return lineRectIntersection(this.componentVisualization, selectionRectangle)
	}

	public toJson(): ShortSaveObject {
		let data = super.toJson() as ShortSaveObject
		data.type = ShortComponent.jsonID

		if (this.scaleProperty.value.value != 1) {
			data.scale = this.scaleProperty.value.value
		}

		if (this.poleStartElement || this.poleEndElement) {
			const poles: Pole = {
				start: this.poleStart.value.key != "none" ? this.poleStart.value.key : undefined,
				end: this.poleEnd.value.key != "none" ? this.poleEnd.value.key : undefined,
			}
			data.poles = poles
		}

		return data
	}

	public toTikzString(): string {
		let command: TikzPathCommand = {
			options: ["draw"],
			additionalNodes: [],
			coordinates: [],
			connectors: [],
		}
		this.buildTikzCommand(command)
		return buildTikzStringFromPathCommand(command)
	}

	protected buildTikzCommand(command: TikzPathCommand): void {
		super.buildTikzCommand(command)
		let options: string[] = ["short"]

		if (this.poleStartElement || this.poleEndElement) {
			if (this.poleStart.value.shortcut != null && this.poleEnd.value.shortcut != null) {
				options.push(this.poleStart.value.shortcut + "-" + this.poleEnd.value.shortcut)
			} else {
				options.push("bipole nodes={" + this.poleStart.value.key + "}{" + this.poleEnd.value.key + "}")
			}
		}

		const scaleFactor =
			this.scaleProperty.value.value != 1 ? new SVG.Number(this.scaleProperty.value.value * 1.4, "cm") : undefined
		if (scaleFactor) {
			options.push("/tikz/circuitikz/bipoles/length=" + scaleFactor.value.toPrecision(3) + scaleFactor.unit)
		}

		let to: CircuitikzTo = { options: options }
		this.buildTikzPathLabel(to)
		this.buildTikzCurrent(to)
		command.connectors.push(to)
	}

	public remove(): void {
		SnapDragHandler.snapDrag(this, false)
		this.resizable(false)
		this.viewSelected(false)
		this.visualization.remove()
		this.selectionElement?.remove()
		this.labelRendering?.remove()
	}

	public copyForPlacement(): ShortComponent {
		return new ShortComponent()
	}

	protected static idNoOptions(id: string): string {
		return id.split("_").slice(0, 2).join("_")
	}

	public applyJson(saveObject: ShortSaveObject): void {
		super.applyJson(saveObject)

		if (saveObject.poles) {
			if (saveObject.poles.start != undefined) {
				this.poleStart.value = poleChoices.find((choice) => choice.key == saveObject.poles.start)
			}
			if (saveObject.poles.end != undefined) {
				this.poleEnd.value = poleChoices.find((choice) => choice.key == saveObject.poles.end)
			}
		}

		if (saveObject.scale) {
			this.scaleProperty.value = new SVG.Number(saveObject.scale)
		}

		this.update()
		this.visualization.show()
		this.updatePoles()
	}

	public static fromJson(saveObject: ShortSaveObject): ShortComponent {
		return new ShortComponent()
	}
}
