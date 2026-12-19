import * as SVG from "@svgdotjs/svg.js"
import {
	BooleanProperty,
	buildTikzStringFromNodeCommand,
	CanvasController,
	ChoiceEntry,
	ChoiceProperty,
	CircuitComponent,
	ComponentSymbol,
	defaultStroke,
	EnumOption,
	InfoProperty,
	MainController,
	NodeComponent,
	NodeSaveObject,
	PropertyCategories,
	SaveController,
	SectionHeaderProperty,
	SliderProperty,
	SnappingInfo,
	SnapPoint,
	SymbolColorable,
	SymbolOption,
	TikzNodeCommand,
	Variant,
} from "../internal"
import { drawNode } from "../ctikz/nodeDrawing"
import { selectedBoxWidth } from "../utils/selectionHelper"
import {
	createDrawingIdPrefix,
	keepClipPathIds,
	renderDrawing,
	useGeneratedDrawings,
	variantOfDrawing,
} from "../utils/symbolDrawing"

export type NodeSymbolSaveObject = NodeSaveObject & {
	id: string
	options?: string[]
	bodyDiodeSolid?: boolean
}

/**
 * The class representing all node components which are based on static symbols from the symbol database, i.e. node circuitikz symbols
 */
export class NodeSymbolComponent extends SymbolColorable(NodeComponent) {
	private static jsonID = "node"
	static {
		CircuitComponent.jsonSaveMap.set(NodeSymbolComponent.jsonID, NodeSymbolComponent)
	}
	/**
	 * All the possible symbol variants for this node component.
	 */
	public referenceSymbol: ComponentSymbol

	protected optionProperties: Map<BooleanProperty, SymbolOption>
	protected optionEnumProperties: Map<ChoiceProperty<ChoiceEntry>, EnumOption>
	/**
	 * The geometry and pins of the current options. Either of the generated drawing or, for nodes without one, the
	 * variant of the symbol in symbols.svg
	 */
	protected componentVariant: Variant
	/** What the visualization was drawn from, to draw it again only if that changed */
	private drawnKey: string
	/** Whether the drawing depends on the orientation, e.g. because the text in it is always upright */
	private isOriented = false
	/**
	 * The scale which is already part of the drawing and its geometry: like in LaTeX, the lines of a scaled node keep
	 * their width. 1 for symbols
	 */
	private drawnScale = new SVG.Point(1, 1)
	/** Prefix of the ids in the drawing (clipping paths), unique in the document */
	private readonly idPrefix = createDrawingIdPrefix()

	protected scaleProperty: SliderProperty

	/**
	 * Whether the transistor's body diode (if any) is drawn solid/filled instead of as a hollow outline,
	 * matching CircuiTikZ's `circuitikz/diode/full` style. Always the same color as the rest of the symbol.
	 */
	private bodyDiodeSolid = false
	private bodyDiodeSolidProperty: BooleanProperty
	private bodyDiodeOptionProperty: BooleanProperty

	constructor(symbol: ComponentSymbol) {
		super()
		this.displayName = symbol.displayName
		this.referenceSymbol = symbol

		this.optionProperties = new Map()
		this.optionEnumProperties = new Map()

		this.scaleState = new SVG.Point(1, 1)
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
			this.scaleState = new SVG.Point(
				Math.sign(this.scaleState.x) * ev.value.value,
				Math.sign(this.scaleState.y) * ev.value.value
			)
			this.update()
		})
		this.properties.add(PropertyCategories.manipulation, this.scaleProperty)

		// initialize UI for options handling
		if (symbol.possibleOptions.length > 0 || symbol.possibleEnumOptions.length > 0) {
			this.properties.add(
				PropertyCategories.options,
				new SectionHeaderProperty("Options", undefined, "options:header")
			)
			for (const option of symbol.possibleOptions) {
				const property = new BooleanProperty(
					option.displayName ?? option.name,
					false,
					false,
					undefined,
					"options:option" + option.name
				)
				if (option.name === "bodydiode") {
					this.bodyDiodeOptionProperty = property
				}
				property.addChangeListener((ev) => {
					this.updateOptions()
				})
				this.optionProperties.set(property, option)
				this.properties.add(PropertyCategories.options, property)
			}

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
				this.bodyDiodeOptionProperty.addChangeListener((ev) => {
					this.bodyDiodeSolidProperty.disabled = !ev.value
				})
				this.properties.add(PropertyCategories.stroke, this.bodyDiodeSolidProperty)
			}
			for (const enumOption of symbol.possibleEnumOptions) {
				let choices: ChoiceEntry[] = enumOption.selectNone ? [{ key: "-", name: "--default--" }] : []
				enumOption.options.forEach((option) => {
					choices.push({ key: option.name, name: option.displayName ?? option.name })
				})
				const property = new ChoiceProperty(
					enumOption.displayName,
					choices,
					choices[0],
					undefined,
					"options:enum_" + enumOption.displayName
				)

				property.addChangeListener((ev) => {
					this.updateOptions()
				})
				this.optionEnumProperties.set(property, enumOption)
				this.properties.add(PropertyCategories.options, property)
			}
		}

		// contains either the generated drawing or a <use> of the symbol, see draw
		this.componentVisualization = CanvasController.instance.canvas.group()
		if (symbol.fillable) {
			this.enableFillColor()
		}
		this.draw()
		this.updateSymbolColors()
		this.updateBodyDiodeStyle()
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
		this.updateBodyDiodeStyle()
	}

	/**
	 * Applies bodyDiodeSolid to a node drawn with its symbol. The symbol's body-diode shape (where tagged in
	 * symbols.svg) references a --bodydiode-fill custom property; setting it to the stroke color fills the diode
	 * solid in the same color as the rest of the symbol, matching CircuiTikZ's `diode/full` style.
	 */
	private updateBodyDiodeStyle(): void {
		if (this.bodyDiodeSolidProperty) {
			this.componentVisualization.node.style.setProperty(
				"--bodydiode-fill",
				this.bodyDiodeSolid ? "var(--stroke-color)" : "none"
			)
		}
	}

	protected optionsFromProperties(): SymbolOption[] {
		const selectedOptions: SymbolOption[] = []
		this.optionProperties.forEach((option, property) => {
			if (property.value) {
				selectedOptions.push(option)
			}
		})
		this.optionEnumProperties.forEach((option, property) => {
			if (property.value.key != "-") {
				selectedOptions.push(
					option.options.find((o) => {
						return o.name == property.value.key
					})
				)
			}
		})
		return selectedOptions
	}

	protected addInfo() {
		this.properties.add(PropertyCategories.info, new SectionHeaderProperty("Info"))
		// the tikz id of the component. e.g. "nmos" in "\node[nmos] at (0,0){};"
		this.properties.add(PropertyCategories.info, new InfoProperty("ID", this.referenceSymbol.tikzName))
	}

	protected setPropertiesFromOptions(options: SymbolOption[]) {
		this.optionProperties.forEach((value, property) => {
			if (options.find((op) => op.name == value.name)) {
				property.value = true
			} else {
				property.value = false
			}
		})
		this.optionEnumProperties.forEach((enumOption, property) => {
			let foundOption = false
			for (const option of enumOption.options) {
				if (options.find((op) => op.name == option.name)) {
					foundOption = true
					property.value = property.entries.find((entry) => entry.key == option.name)
					break
				}
			}
			if (!foundOption) {
				property.value = property.entries[0]
			}
		})
		this.updateOptions()
	}

	protected updateOptions() {
		this.draw()
		this.update()
	}

	/**
	 * Draws the node with the current options and fill color, if they changed since the last time, and updates the
	 * geometry. Returns whether it was drawn again.
	 */
	private draw(): boolean {
		const options = this.optionsFromProperties()
		const tikzOptions = this.referenceSymbol.optionsToStringArray(options)
		if (this.referenceSymbol.requiredTikzOptions) {
			tikzOptions.push(this.referenceSymbol.requiredTikzOptions)
		}
		if (this.bodyDiodeSolid && this.bodyDiodeOptionProperty?.value) {
			tikzOptions.push("circuitikz/diode/full")
		}
		// the drawing only needs to know if there is a fill color, updateSymbolColors sets the variable
		const fill = this.symbolFillColor === null ? null : "var(--fill-color)"

		const orientation = { rotation: this.rotationDeg, scaleX: this.scaleState.x, scaleY: this.scaleState.y }
		const size = new SVG.Point(Math.abs(this.scaleState.x), Math.abs(this.scaleState.y))
		const currentKey = () =>
			JSON.stringify([tikzOptions, fill, size.x, size.y, this.isOriented ? orientation : null])
		if (currentKey() === this.drawnKey) {
			return false
		}

		const symbolVariant = this.referenceSymbol.getVariant(options)
		const drawing =
			useGeneratedDrawings ? drawNode(this.referenceSymbol.tikzName, tikzOptions, fill, orientation) : null
		this.isOriented = drawing?.oriented ?? false
		this.drawnScale = drawing ? size : new SVG.Point(1, 1)
		this.drawnKey = currentKey()

		this.componentVisualization.node.replaceChildren()
		if (drawing) {
			this.componentVariant = variantOfDrawing(drawing, symbolVariant)
			const palette = {
				current: "var(--stroke-color)",
				initial: fill ?? defaultStroke,
				black: defaultStroke,
				white: "var(--background-color)",
			}
			const { mid, viewBox } = this.componentVariant
			renderDrawing(this.componentVisualization, drawing, palette, mid, viewBox, this.idPrefix)
		} else {
			this.componentVariant = symbolVariant
			this.componentVisualization.add(new SVG.Use().use(symbolVariant.symbol.id()).fill("none"))
		}

		const { mid, viewBox, textPosition, pins } = this.componentVariant
		this.referencePosition = mid
		this.size = new SVG.Point(viewBox.w, viewBox.h)
		this.defaultTextPosition = textPosition.point.add(mid)
		this.snappingPoints = pins.map((pin) => new SnapPoint(this, pin.name, pin.point.add(mid)))
		return true
	}

	public toSVG(defs: Map<string, SVG.Element>): SVG.Element {
		const copy = super.toSVG(defs)
		keepClipPathIds(this.visualization, copy)
		return copy
	}

	public getSnappingInfo(): SnappingInfo {
		return {
			trackedSnappingPoints: this.snappingPoints,
			additionalSnappingPoints: [new SnapPoint(this, "center", this.componentVariant.mid)],
		}
	}

	/** The drawing already has its size, only the mirroring is left */
	protected drawingTransformScale(): SVG.Point {
		return this.scaleState.div(this.drawnScale)
	}

	public update() {
		// the size and, for some nodes, the orientation are part of the drawing
		this.draw()
		let m = this.getTransformMatrix()
		this.componentVisualization.transform(m)
		this._bbox = this.componentVariant.viewBox.transform(m)

		this.updatePositionedLabel()

		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints()
	}

	protected recalculateSelectionVisuals(): void {
		if (this.selectionElement) {
			// use the saved position instead of the bounding box (bbox position fails in safari)
			let bbox = this.componentVariant.viewBox
			let maxStroke = this.componentVariant.maxStroke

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

		if (this.componentVariant.options.length > 0) {
			data.options = this.componentVariant.options.map((option) => option.displayName ?? option.name)
		}
		if (this.name.value) {
			data.name = this.name.value
		}
		if (this.bodyDiodeSolid) {
			data.bodyDiodeSolid = true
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
		command.options.push(...this.referenceSymbol.optionsToStringArray(this.optionsFromProperties()))
		if (this.referenceSymbol.requiredTikzOptions) {
			command.options.push(this.referenceSymbol.requiredTikzOptions)
		}
		if (this.bodyDiodeSolid && this.bodyDiodeOptionProperty?.value) {
			command.options.push("circuitikz/diode/full")
		}
		command.options.push(...this.symbolColorTikzOptions())
		super.buildTikzCommand(command)
	}

	protected applyJson(saveObject: NodeSymbolSaveObject): void {
		super.applyJson(saveObject)
		let options = saveObject.options ?? []
		this.setPropertiesFromOptions(this.referenceSymbol.getOptionsFromOptionNames(options))
		this.scaleProperty.value = new SVG.Number(Math.abs(this.scaleState.x))
		if (this.bodyDiodeSolidProperty) {
			this.bodyDiodeSolidProperty.disabled = !this.bodyDiodeOptionProperty.value
			if (saveObject.bodyDiodeSolid) {
				this.bodyDiodeSolidProperty.value = true
				this.bodyDiodeSolid = true
			}
		}
		this.update()
		this.updateTheme()
	}

	public static fromJson(saveObject: NodeSymbolSaveObject): NodeSymbolComponent {
		let symbol: ComponentSymbol

		if (SaveController.instance.currentlyLoadedSaveVersion != "") {
			symbol = MainController.instance.symbols.find((symbol) => symbol.tikzName == saveObject.id)
		} else {
			let idParts = saveObject.id.split("_")
			symbol = MainController.instance.symbols.find(
				(symbol) => symbol.tikzName == idParts[1].replaceAll("-", " ")
			)
			saveObject.options = idParts.slice(2)
		}
		if (symbol) {
			let nodeComponent: NodeSymbolComponent = new NodeSymbolComponent(symbol)
			return nodeComponent
		} else {
			console.error("no node symbol found for saveObject: " + JSON.stringify(saveObject))
			return null
		}
	}

	public copyForPlacement(): NodeSymbolComponent {
		let newComponent = new NodeSymbolComponent(this.referenceSymbol)
		newComponent.rotationDeg = this.rotationDeg
		newComponent.scaleState = new SVG.Point(this.scaleState)
		return newComponent
	}
}
