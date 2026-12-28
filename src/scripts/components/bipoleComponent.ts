import * as SVG from "@svgdotjs/svg.js"
import {
	ChoiceProperty,
	CircuitikzTo,
	defaultStroke,
	EnvironmentVariableController,
	InfoProperty,
	PathComponent,
	PathLabelable,
	PathSaveObject,
	PropertyCategories,
	SectionHeaderProperty,
	SelectionController,
	SliderProperty,
	SnapPoint,
	SnappingInfo,
	TikzPathCommand,
} from "../internal"
import { createPathPlacer, type PlacedPath } from "../ctikz/annotations"
import { documentOptions, type PathPlacement } from "../ctikz/nodeDrawing"
import { createPole, movePole, toTikzVector } from "../utils/symbolDrawing"

//TODO: add "line join" to poles, i.e. dot (.): this is essentially just a square with side length = line width (chapter 6.4 in documentation)
export type PoleEntry = { key: string; name: string; shortcut: string }
export const poleChoices: PoleEntry[] = [
	{ key: "none", name: "none", shortcut: "" },
	{ key: "circ", name: "circ", shortcut: "*" },
	{ key: "ocirc", name: "ocirc", shortcut: "o" },
	{ key: "diamondpole", name: "diamond", shortcut: "d" },
	{ key: "odiamondpole", name: "odiamond", shortcut: null },
	{ key: "squarepole", name: "square", shortcut: null },
	{ key: "osquarepole", name: "osquare", shortcut: null },
]

export type Pole = {
	start?: string
	end?: string
}

export type BipoleSaveObject = PathSaveObject & {
	/** the path style, e.g. "american resistor" or "short" */
	id: string
	scale?: number
	poles?: Pole
}

/**
 * The base class of everything that CircuiTikZ places between two points with `to[…]`: the path symbols, short and open.
 * It has the poles, the scale and the label. Subclasses draw what is between the two points.
 *
 * At the end of their `applyJson`, the subclasses have to call {@link finishLoading}.
 */
export abstract class BipoleComponent extends PathLabelable(PathComponent) {
	protected static readonly jsonID = "path"

	/** The direction of the path in degrees, counterclockwise */
	protected rotationDeg = 0

	protected scaleProperty: SliderProperty

	private poleStart: ChoiceProperty<PoleEntry>
	private poleEnd: ChoiceProperty<PoleEntry>
	private poleStartElement: SVG.Element = null
	private poleEndElement: SVG.Element = null

	private readonly placePath = createPathPlacer()

	/**
	 * @param tikzName the path style, e.g. "american resistor"
	 */
	constructor(public readonly tikzName: string) {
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
		const createPoleProperty = (label: string, id: string) => {
			const property = new ChoiceProperty<PoleEntry>(label, poleChoices, poleChoices[0], undefined, id)
			property.addChangeListener((ev) => this.updatePoles())
			this.properties.add(PropertyCategories.options, property)
			return property
		}
		this.poleStart = createPoleProperty("Start", "options:poles_start")
		this.poleEnd = createPoleProperty("End", "options:poles_end")
	}

	/**
	 * The snapping points of the two ends, which have to be the first ones of the component. They need the transform
	 * matrix, so a subclass can only create them after everything that its matrix depends on.
	 */
	protected createEndSnapPoints(): SnapPoint[] {
		return [0, 1].map(() => new SnapPoint(this, null, new SVG.Point(0, 0)))
	}

	protected addInfo() {
		this.properties.add(PropertyCategories.info, new SectionHeaderProperty("Info"))
		this.properties.add(PropertyCategories.info, new InfoProperty("ID", this.tikzName))
	}

	/** Draws what is between the two points. The position and the direction are already updated. */
	protected abstract updateSymbol(): void

	/** The TikZ options of the symbol, without its name */
	protected symbolOptions(): string[] {
		return []
	}

	/** The options of the symbol in its drawing, without the ones that the drawing code doesn't know */
	protected drawnSymbolOptions(): string[] {
		return this.symbolOptions()
	}

	/** How CircuiTikZ places the symbol on the path */
	protected placement(): Omit<PathPlacement, "direction"> {
		return {
			mirror: false,
			invert: false,
			scale: this.scaleProperty.value.value,
			voltageConvention: EnvironmentVariableController.instance.getGlobalSettings().voltageConvention,
		}
	}

	protected placedPath(): PlacedPath | null {
		return this.placePath(
			this.tikzName,
			this.drawnSymbolOptions(),
			toTikzVector(this.referencePoints),
			this.placement()
		)
	}

	public flip(horizontal: boolean): void {
		const [start, end] = this.referencePoints
		if (horizontal) {
			this.referencePoints = [new SVG.Point(start.x, end.y), new SVG.Point(end.x, start.y)]
		} else {
			this.referencePoints = [new SVG.Point(end.x, start.y), new SVG.Point(start.x, end.y)]
		}
		this.update()
	}

	public recalculateSnappingPoints(): void {
		const inverseTransform = this.getTransformMatrix().inverse()
		this.snappingPoints[0].updateRelPosition(this.referencePoints[0].transform(inverseTransform))
		this.snappingPoints[1].updateRelPosition(this.referencePoints[1].transform(inverseTransform))
		super.recalculateSnappingPoints()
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

	/** The elements of the poles which are drawn */
	protected get poleElements(): SVG.Element[] {
		return [this.poleStartElement, this.poleEndElement].filter((element) => element)
	}

	/** The line width poles are drawn with, matching the component's own stroke. 0.4pt (`\pgflinewidth`'s default) unless overridden. */
	protected poleLineWidth(): number {
		return 0.4
	}

	/** The global defaults that the poles were drawn with */
	/** The global defaults and the settings of the component that the poles were drawn with */
	private polesDrawnWith: string

	/** `\ctikzset` keys of the component which its poles read, e.g. "nodes width=0.1" */
	protected poleSettings(): string {
		return ""
	}

	private get polesKey(): string {
		return JSON.stringify([documentOptions.defaults, this.poleSettings(), this.poleLineWidth()])
	}

	protected updatePoles() {
		this.polesDrawnWith = this.polesKey
		const replacePole = (element: SVG.Element, name: string) => {
			element?.remove()
			if (name == "none") {
				return null
			}
			const pole = createPole(name, this.scaleProperty.value.value, this.poleSettings(), this.poleLineWidth())
			this.visualization.add(pole)
			return pole
		}
		this.poleStartElement = replacePole(this.poleStartElement, this.poleStart.value.key)
		this.poleEndElement = replacePole(this.poleEndElement, this.poleEnd.value.key)
		this.updatePolePositions()
	}

	private updatePolePositions() {
		if (this.poleStartElement) {
			movePole(this.poleStartElement, this.referencePoints[0])
		}
		if (this.poleEndElement) {
			movePole(this.poleEndElement, this.referencePoints[1])
		}
	}

	public update(): void {
		const [start, end] = this.referencePoints
		this.position = start.add(end).div(2)
		this.rotationDeg = (Math.atan2(start.y - end.y, end.x - start.x) * 180) / Math.PI

		this.updateSymbol()
		this.recalculateResizePoints()
		if (this.polesDrawnWith !== undefined && this.polesDrawnWith !== this.polesKey) {
			this.updatePoles()
		}
		this.updatePolePositions()
		this.updateAnnotations()
		this._bbox = this.visualization.bbox()

		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints()
	}

	public viewSelected(show: boolean): void {
		super.viewSelected(show)
		this.resizable(this.isSelected && show && SelectionController.instance.currentlySelectedComponents.length == 1)
	}

	/** From the coordinates of the symbol, with the middle of the path as the origin, to world coordinates */
	public getTransformMatrix(): SVG.Matrix {
		return new SVG.Matrix({
			rotate: -this.rotationDeg,
			translate: [this.position.x, this.position.y],
		})
	}

	public updateTheme() {
		this.labelRendering?.fill(this.labelColor?.value ? this.labelColor.value.toString() : defaultStroke)
	}

	public toJson(): BipoleSaveObject {
		const data = super.toJson() as BipoleSaveObject
		data.type = BipoleComponent.jsonID
		data.id = this.tikzName
		const scale = this.scaleProperty.value.value
		if (scale != 1) {
			data.scale = scale
		}
		if (this.hasPoles) {
			const keyOf = (pole: PoleEntry) => (pole.key != "none" ? pole.key : undefined)
			data.poles = { start: keyOf(this.poleStart.value), end: keyOf(this.poleEnd.value) }
		}
		return data
	}

	protected applyJson(saveObject: BipoleSaveObject): void {
		super.applyJson(saveObject)
		if (saveObject.scale) {
			this.scaleProperty.value = new SVG.Number(saveObject.scale)
		}
		if (saveObject.poles?.start != undefined) {
			this.poleStart.value = poleChoices.find((choice) => choice.key == saveObject.poles.start)
		}
		if (saveObject.poles?.end != undefined) {
			this.poleEnd.value = poleChoices.find((choice) => choice.key == saveObject.poles.end)
		}
	}

	/** Shows the component after everything is loaded */
	protected finishLoading() {
		this.update()
		this.visualization.show()
		this.updatePoles()
		this.updateTheme()
	}

	private get hasPoles(): boolean {
		return this.poleStart.value.key != "none" || this.poleEnd.value.key != "none"
	}

	protected buildTikzCommand(command: TikzPathCommand): void {
		super.buildTikzCommand(command)
		command.options.push("draw")
		const options = [this.tikzName, ...this.symbolOptions(), ...this.styleOptions()]

		if (this.hasPoles) {
			const [start, end] = [this.poleStart.value, this.poleEnd.value]
			if (start.shortcut != null && end.shortcut != null) {
				options.push(start.shortcut + "-" + end.shortcut)
			} else {
				options.push("bipole nodes={" + start.key + "}{" + end.key + "}")
			}
		}

		const scale = this.scaleProperty.value.value
		if (scale != 1) {
			options.push("/tikz/circuitikz/bipoles/length=" + (scale * 1.4).toPrecision(3) + "cm")
		}

		const to: CircuitikzTo = { options }
		this.buildTikzAnnotations(to)
		command.connectors.push(to)
	}

	/** More TikZ options, which don't change the shape of the symbol: its colors and how it is placed */
	protected styleOptions(): string[] {
		return []
	}

	public remove(): void {
		this.resizable(false)
		super.remove()
		this.labelRendering?.remove()
	}
}
