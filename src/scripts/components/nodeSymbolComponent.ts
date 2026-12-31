import * as SVG from "@svgdotjs/svg.js"
import {
	BooleanProperty,
	DefaultableSwitchProperty,
	buildTikzStringFromNodeCommand,
	CanvasController,
	CircuitComponent,
	ComponentSymbol,
	defaultStroke,
	InfoProperty,
	LineWidthable,
	MainController,
	MAX_FACTOR,
	NodeComponent,
	NodeSaveObject,
	PropertyCategories,
	SavedOptions,
	SectionHeaderProperty,
	SliderProperty,
	SnappingInfo,
	SnapPoint,
	SymbolColorable,
	TikzNodeCommand,
	SymbolOptionProperties,
} from "../internal"
import { documentOptions, drawNode } from "../ctikz/nodeDrawing"
import { selectedBoxWidth } from "../utils/selectionHelper"
import {
	createDrawingIdPrefix,
	drawComponent,
	renderDrawing,
	geometryOfDrawing,
	type SymbolGeometry,
} from "../utils/symbolDrawing"

/** Not in the list of options of the symbols, since it only has an effect together with "bodydiode" */
const solidBodyDiodeKey = "diode/full"

export type NodeSymbolSaveObject = NodeSaveObject & {
	id: string
	options?: SavedOptions
}

/**
 * The class representing all node components which are drawn by the generated code, i.e. node circuitikz symbols
 */
export class NodeSymbolComponent extends LineWidthable(SymbolColorable(NodeComponent)) {
	private static jsonID = "node"
	static {
		CircuitComponent.jsonSaveMap.set(NodeSymbolComponent.jsonID, NodeSymbolComponent)
	}
	/**
	 * All the possible symbol variants for this node component.
	 */
	public referenceSymbol: ComponentSymbol

	private symbolOptionProperties: SymbolOptionProperties
	/** the geometry of the current drawing */
	protected geometry: SymbolGeometry
	/** What the visualization was drawn from, to draw it again only if that changed */
	private drawnKey: string
	/** Whether the drawing depends on the orientation, e.g. because the text in it is always upright */
	private isOriented = false
	/** Prefix of the ids in the drawing (clipping paths), unique in the document */
	private readonly idPrefix = createDrawingIdPrefix()

	protected scaleProperty: SliderProperty

	/**
	 * Whether the transistor's body diode (if any) is drawn solid/filled instead of as a hollow outline,
	 * matching CircuiTikZ's `circuitikz/diode/full` style. Always the same color as the rest of the symbol.
	 */
	private bodyDiodeSolid = false
	private bodyDiodeSolidProperty: BooleanProperty
	private bodyDiodeOptionProperty: DefaultableSwitchProperty

	/** @param preset the options of a new component, see LibraryPreset */
	constructor(
		symbol: ComponentSymbol,
		private readonly preset?: SavedOptions
	) {
		super()
		this.displayName = symbol.displayName
		this.referenceSymbol = symbol

		this.scaleState = new SVG.Point(1, 1)
		this.scaleProperty = new SliderProperty(
			"Scale",
			0.1,
			10,
			0.01,
			new SVG.Number(1),
			{ min: 0.1, max: MAX_FACTOR },
			undefined,
			"manipulation:scale"
		)
		this.scaleProperty.addChangeListener((ev) => {
			this.scaleState = new SVG.Point(
				Math.sign(this.scaleState.x) * ev.value.value,
				Math.sign(this.scaleState.y) * ev.value.value
			)
			this.update()
		})
		this.properties.add(PropertyCategories.manipulation, this.scaleProperty)

		this.symbolOptionProperties = new SymbolOptionProperties(symbol, this.properties, () => this.update())
		if (preset) {
			this.symbolOptionProperties.applyJson(preset)
		}
		this.bodyDiodeOptionProperty = this.symbolOptionProperties.findSwitch("bodydiode")
		if (this.bodyDiodeOptionProperty) {
			this.bodyDiodeSolidProperty = new BooleanProperty(
				"solid body diode",
				false,
				false,
				undefined,
				"options:bodydiode_solid"
			)
			this.bodyDiodeSolidProperty.disabled = true
			this.bodyDiodeSolidProperty.addChangeListener((ev) => {
				this.bodyDiodeSolid = ev.value
				this.updateTheme()
			})
			this.bodyDiodeOptionProperty.addChangeListener(() => {
				this.bodyDiodeSolidProperty.disabled = !this.bodyDiodeOptionProperty.effective
			})
			this.properties.add(PropertyCategories.stroke, this.bodyDiodeSolidProperty)
		}

		this.componentVisualization = CanvasController.instance.canvas.group()
		if (symbol.fillable) {
			this.enableFillColor()
		}
		this.draw()
		this.updateSymbolColors()
		this.visualization.add(this.componentVisualization)
		this.dragElement = this.componentVisualization

		this.addInfo()
	}

	public resizable(resize: boolean): void {}

	public updateTheme(): void {
		super.updateTheme()
		if (this.draw()) {
			this.update()
		}
		this.updateSymbolColors()
	}

	protected addInfo() {
		this.properties.add(PropertyCategories.info, new SectionHeaderProperty("Info"))
		// the tikz id of the component. e.g. "nmos" in "\node[nmos] at (0,0){};"
		this.properties.add(PropertyCategories.info, new InfoProperty("ID", this.referenceSymbol.tikzName))
	}

	/**
	 * Draws the node with the current options and fill color, if they changed since the last time, and updates the
	 * geometry. Returns whether it was drawn again.
	 */
	private draw(): boolean {
		const tikzOptions = this.symbolOptionProperties.tikzOptions
		if (this.bodyDiodeSolid && this.bodyDiodeOptionProperty?.effective) {
			tikzOptions.push("circuitikz/" + solidBodyDiodeKey)
		}
		// the drawing only needs to know if there is a fill color, updateSymbolColors sets the variable
		const fill = this.symbolFillColor === null ? null : "var(--fill-color)"

		const orientation = { rotation: this.rotationDeg, scaleX: this.scaleState.x, scaleY: this.scaleState.y }
		const size = new SVG.Point(Math.abs(this.scaleState.x), Math.abs(this.scaleState.y))
		const currentKey = () =>
			JSON.stringify([
				tikzOptions,
				fill,
				size.x,
				size.y,
				this.isOriented ? orientation : null,
				this.lineWidth,
				documentOptions.defaults,
			])
		if (currentKey() === this.drawnKey) {
			return false
		}

		const drawing = drawComponent(
			this.referenceSymbol,
			tikzOptions,
			size,
			this.symbolOptionProperties.drawingWithOtherOptions((names) =>
				drawNode(this.referenceSymbol.tikzName, names, fill, orientation, this.lineWidth)
			)
		)
		this.isOriented = drawing.oriented
		this.drawnKey = currentKey()
		// what "default" means may have changed
		this.symbolOptionProperties.updateDefaults()
		if (this.bodyDiodeSolidProperty) {
			this.bodyDiodeSolidProperty.disabled = !this.bodyDiodeOptionProperty.effective
		}

		this.geometry = geometryOfDrawing(
			drawing,
			this.referenceSymbol.pinNames(this.symbolOptionProperties.selected, drawing.params)
		)
		const { mid, viewBox, textPosition, pins } = this.geometry
		const palette = {
			current: "var(--stroke-color)",
			initial: fill ?? defaultStroke,
			document: defaultStroke,
			black: defaultStroke,
			white: "var(--background-color)",
		}
		renderDrawing(this.componentVisualization, drawing, palette, mid, viewBox, this.idPrefix)

		this.referencePosition = mid
		this.size = new SVG.Point(viewBox.w, viewBox.h)
		this.defaultTextPosition = textPosition.point.add(mid)
		this.snappingPoints = pins.map((pin) => new SnapPoint(this, pin.name, pin.point.add(mid)))
		return true
	}

	/** Options of the file that this version doesn't offer, as text, or "" */
	public get otherOptions(): string {
		return this.symbolOptionProperties.otherDescription
	}

	public get otherOptionsDrawn(): boolean {
		return this.symbolOptionProperties.otherDrawn
	}

	public getSnappingInfo(): SnappingInfo {
		return {
			trackedSnappingPoints: this.snappingPoints,
			additionalSnappingPoints: [new SnapPoint(this, "center", this.geometry.mid)],
		}
	}

	protected namedAnchor(name: string): SVG.Point | null {
		return this.geometry.namedAnchor(name)?.add(this.geometry.mid) ?? null
	}

	/**
	 * The drawing already has its size, only the mirroring is left: like in LaTeX, the lines of a scaled node keep their
	 * width
	 */
	protected drawingTransformScale(): SVG.Point {
		return new SVG.Point(Math.sign(this.scaleState.x), Math.sign(this.scaleState.y))
	}

	public update() {
		// the size and, for some nodes, the orientation are part of the drawing
		this.draw()
		let m = this.getTransformMatrix()
		this.componentVisualization.transform(m)
		this._bbox = this.geometry.viewBox.transform(m)

		this.updatePositionedLabel()

		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints()
	}

	protected recalculateSelectionVisuals(): void {
		if (this.selectionElement) {
			// use the saved position instead of the bounding box (bbox position fails in safari)
			let bbox = this.geometry.viewBox
			let maxStroke = this.geometry.maxStroke

			this.selectionElement
				.size(bbox.w + maxStroke + selectedBoxWidth, bbox.h + maxStroke + selectedBoxWidth)
				.transform(
					this.getTransformMatrix().multiply(
						new SVG.Matrix({
							translate: [
								bbox.x - (selectedBoxWidth + maxStroke) / 2,
								bbox.y - (selectedBoxWidth + maxStroke) / 2,
							],
						})
					)
				)
		}
	}

	public toJson(): NodeSymbolSaveObject {
		let data = super.toJson() as NodeSymbolSaveObject
		data.type = NodeSymbolComponent.jsonID
		data.id = this.referenceSymbol.tikzName

		const options = this.symbolOptionProperties.toJson()
		if (options) {
			data.options = options
		}
		if (this.bodyDiodeSolid) {
			data.options = { ...data.options, [solidBodyDiodeKey]: true }
		}

		return data
	}

	public toTikzString(): string {
		let command: TikzNodeCommand = {
			options: [this.referenceSymbol.tikzName],
			additionalNodes: [],
		}
		this.buildTikzCommand(command)
		return buildTikzStringFromNodeCommand(command)
	}

	protected buildTikzCommand(command: TikzNodeCommand): void {
		command.options.push(...this.symbolOptionProperties.tikzOptions)
		if (this.bodyDiodeSolid && this.bodyDiodeOptionProperty?.effective) {
			command.options.push("circuitikz/" + solidBodyDiodeKey)
		}
		command.options.push(...this.symbolColorTikzOptions())
		super.buildTikzCommand(command)
	}

	protected applyJson(saveObject: NodeSymbolSaveObject): void {
		super.applyJson(saveObject)
		const { [solidBodyDiodeKey]: solidBodyDiode, ...options } = saveObject.options ?? {}
		this.symbolOptionProperties.applyJson(options)
		this.scaleProperty.value = new SVG.Number(Math.abs(this.scaleState.x))
		if (this.bodyDiodeSolidProperty) {
			this.bodyDiodeSolidProperty.disabled = !this.bodyDiodeOptionProperty.effective
			if (solidBodyDiode) {
				this.bodyDiodeSolidProperty.value = true
				this.bodyDiodeSolid = true
			}
		}
		this.update()
		this.updateTheme()
	}

	public static fromJson(saveObject: NodeSymbolSaveObject): NodeSymbolComponent {
		const symbol = MainController.instance.symbols.find((symbol) => symbol.tikzName == saveObject.id)
		return symbol ? new NodeSymbolComponent(symbol) : null
	}

	public copyForPlacement(): NodeSymbolComponent {
		let newComponent = new NodeSymbolComponent(this.referenceSymbol, this.preset)
		newComponent.rotationDeg = this.rotationDeg
		newComponent.scaleState = new SVG.Point(this.scaleState)
		return newComponent
	}
}
