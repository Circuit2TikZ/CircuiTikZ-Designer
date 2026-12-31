import {
	type BlockText,
	blockText,
	blockTextOptions,
	blockTextProblem,
	blockTextTitle,
	takeBlockText,
} from "../ctikz/blockTexts"
import { symbolThickness, thicknessKey } from "../ctikz/classKeys"
import { OPTIONS } from "../../generated/ctikz/options"
import { toHex } from "../ctikz/color"
import type { LibraryColor, LibraryNumber } from "../ctikz/library"
import { circuitikzValue, effectiveParams, isDefaultOption, type NodeDrawing } from "../ctikz/nodeDrawing"
import { MAX_COUNT, OPEN_KEY } from "../ctikz/optstore"
import {
	FLIPFLOP_PINS,
	labelList,
	pinLabel,
	pinLabelOptions,
	savedMuxPins,
	savedPinLabels,
	takePinLabel,
} from "../ctikz/pinLabels"
import { isKnownDefault, numberOptions, offValue, switchedOption, tikzOption, valueName } from "../ctikz/optionSwitches"

export { tikzOption }
import { choiceValues, isStyleChoice, STYLE_CHOICES } from "../ctikz/styleChoices"
import {
	BooleanProperty,
	ChoiceEntry,
	ChoiceProperty,
	ComponentSymbol,
	DefaultableColorProperty,
	DefaultableSliderProperty,
	DefaultableSwitchProperty,
	EnumOption,
	ImportedOptionsProperty,
	MAX_FACTOR,
	MAX_LENGTH,
	OptionValue,
	parseOption,
	PinLabelProperty,
	PinLabelsProperty,
	PropertiesCollection,
	PropertyCategories,
	SavedOptions,
	SectionHeaderProperty,
	SymbolOption,
	type TypedLimits,
} from "../internal"

const toKeyValue = (name: string) => {
	const [key, value] = parseOption(name)
	return { key, value }
}

/** The entry of a choice for "none of its options": it follows the global default if the choice can have one */
const DEFAULT_ENTRY = "-"

/** The values that can be typed for a number: more than the slider offers, if CircuiTikZ has no limit */
function typedLimits(number: LibraryNumber): TypedLimits {
	const kind = OPTIONS.params[number.key]
	const steps = kind === "count"
	const largest =
		steps ? MAX_COUNT
		: kind === "length" ? MAX_LENGTH
		: MAX_FACTOR
	const [min, max] = number.limits ?? [number.min, largest]
	return { min, max, steps }
}

/** A choice between values of one key, e.g. `tripoles/european not symbol`. It can follow a global default. */
interface ValueChoice {
	key: string
	/** CircuiTikZ's own value as an option, if none of the offered ones is it, e.g. "…not symbol=triangle" */
	circuitikzOption?: SymbolOption
}

/**
 * The properties for the options of a symbol: a switch for each option and a list for each choice. Options that
 * CircuiTikZ can switch off, and choices between values of one key, can follow the global defaults (their value isn't
 * saved then). The others are off or have none of their options selected.
 */
export class SymbolOptionProperties {
	/** options without an "off" in CircuiTikZ (`box`, `photo`, …) */
	private readonly flags = new Map<BooleanProperty, SymbolOption>()
	private readonly switches = new Map<DefaultableSwitchProperty, SymbolOption>()
	private readonly choices = new Map<ChoiceProperty<ChoiceEntry>, EnumOption>()
	private readonly valueChoices = new Map<ChoiceProperty<ChoiceEntry>, ValueChoice>()
	/** The class key for the thickness of the symbol, e.g. `resistors/thickness`. Undefined if it changes nothing. */
	private readonly thicknessKey: string | undefined
	/** Relative to the line width. A missing one follows the global default. */
	private thickness: DefaultableSliderProperty | undefined
	/** E.g. the number of pins. A missing one follows the global default. */
	private readonly numbers = new Map<DefaultableSliderProperty, LibraryNumber>()
	/** E.g. of the segments of a display. A missing one follows the global default. */
	private readonly colors = new Map<DefaultableColorProperty, LibraryColor>()
	/** The texts inside of the symbol. A missing one follows the global default. */
	private readonly texts = new Map<PinLabelProperty, BlockText>()
	/** The labels of the pins of a flip-flop or a multiplexer */
	private readonly pinLabels: PinLabelsProperty | undefined
	/**
	 * Options that the panel doesn't offer, e.g. from a TikZ import or a newer version of the app. They are saved again,
	 * exported and drawn, if the drawing code knows them.
	 */
	private readonly imported: ImportedOptionsProperty

	/**
	 * @param properties the properties are added to it
	 * @param onChange is called when the user changes an option
	 */
	constructor(
		private readonly symbol: ComponentSymbol,
		properties: PropertiesCollection,
		onChange: () => void
	) {
		this.imported = new ImportedOptionsProperty(
			"Imported options",
			"Options which the panel doesn't offer, kept from where the component came from. Without them, it follows the global defaults.",
			"options:imported"
		)
		this.imported.addChangeListener(() => {
			this.imported.drawn = true
			onChange()
		})
		properties.add(PropertyCategories.info, this.imported)
		this.thicknessKey = thicknessKey(this.type, symbol.tikzName)
		if (this.thicknessKey) {
			this.thickness = new DefaultableSliderProperty(
				"Thickness",
				0,
				20,
				0.1,
				null,
				() => symbolThickness(this.type, symbol.tikzName, this.otherTikzOptions),
				{ min: 0, max: MAX_FACTOR },
				"How thick the lines of the symbol are, relative to the line width",
				"options:thickness"
			)
			this.thickness.addChangeListener(() => onChange())
			properties.add(PropertyCategories.stroke, this.thickness)
		}
		const all = [
			symbol.possibleTexts,
			symbol.possibleNumbers,
			symbol.possibleColors,
			symbol.possibleOptions,
			symbol.possibleEnumOptions,
		]
		if (all.every((offered) => offered.length == 0) && !symbol.pinLabels) {
			return
		}
		properties.add(PropertyCategories.options, new SectionHeaderProperty("Options", undefined, "options:header"))
		for (const key of symbol.possibleTexts) {
			const property = new PinLabelProperty(
				blockTextTitle(key),
				() => ({
					text: blockText(key, effectiveParams(this.type, this.symbol.tikzName, this.untitledTikzOptions)),
					clock: false,
					negated: false,
				}),
				"options:text_" + key,
				blockTextProblem,
				false
			)
			property.addChangeListener(() => onChange())
			this.texts.set(property, key)
			properties.add(PropertyCategories.options, property)
		}
		for (const number of symbol.possibleNumbers) {
			const property = new DefaultableSliderProperty(
				number.displayName,
				number.min,
				number.max,
				number.step,
				null,
				() => this.numberInEffect(number.key),
				typedLimits(number),
				undefined,
				"options:number_" + number.key
			)
			property.addChangeListener(() => {
				this.updatePins()
				onChange()
			})
			this.numbers.set(property, number)
			properties.add(PropertyCategories.options, property)
		}
		for (const color of symbol.possibleColors) {
			const property = new DefaultableColorProperty(
				color.displayName,
				null,
				() => String(effectiveParams(this.type, this.symbol.tikzName, this.drawnTikzOptions)[color.key]),
				undefined,
				"options:color_" + color.key
			)
			property.addChangeListener(() => onChange())
			this.colors.set(property, color)
			properties.add(PropertyCategories.options, property)
		}
		// an option which is a value of a style, e.g. `quadpoles style=inline`, is a list of the style's values: the
		// component can then follow the global default, or set another value against it
		const styles: EnumOption[] = []
		const isStyle = (option: SymbolOption) => {
			const [key, value] = parseOption(option.name)
			return typeof value !== "boolean" && isStyleChoice(key)
		}
		for (const option of symbol.possibleOptions.filter(isStyle)) {
			const [key, offered] = parseOption(option.name)
			const prefix = option.name.slice(0, option.name.indexOf(key))
			styles.push({
				displayName: STYLE_CHOICES.find((choice) => choice.key === key).label,
				selectNone: true,
				options: choiceValues(key).map((value) =>
					value === offered ? option : (
						{ name: `${prefix}${key}=${value}`, displayName: valueName(key, value) }
					)
				),
			})
		}
		for (const option of symbol.possibleOptions.filter((option) => !isStyle(option))) {
			const label = option.displayName ?? option.name
			const id = "options:option" + option.name
			if (offValue(option.name) !== undefined) {
				const property = new DefaultableSwitchProperty(label, null, () => this.isDefault(option), undefined, id)
				property.addChangeListener(() => onChange())
				this.switches.set(property, option)
				properties.add(PropertyCategories.options, property)
			} else {
				const property = new BooleanProperty(label, false, false, undefined, id)
				property.addChangeListener(() => onChange())
				this.flags.set(property, option)
				properties.add(PropertyCategories.options, property)
			}
		}
		for (const choice of [...styles, ...symbol.possibleEnumOptions]) {
			const valueChoice = choice.selectNone ? this.asValueChoice(choice) : undefined
			const entries: ChoiceEntry[] = choice.selectNone ? [{ key: DEFAULT_ENTRY, name: "--default--" }] : []
			for (const option of choice.options) {
				entries.push({ key: option.name, name: option.displayName ?? option.name })
			}
			if (valueChoice?.circuitikzOption) {
				const { name, displayName } = valueChoice.circuitikzOption
				entries.push({ key: name, name: displayName })
			}
			const property = new ChoiceProperty(
				choice.displayName,
				entries,
				entries[0],
				undefined,
				"options:enum_" + choice.displayName
			)
			property.addChangeListener(() => onChange())
			this.choices.set(property, choice)
			if (valueChoice) {
				this.valueChoices.set(property, valueChoice)
			}
			properties.add(PropertyCategories.options, property)
		}
		const shape = symbol.pinLabels
		if (shape) {
			// flip-flops and multiplexers have no pins in common
			const id = "options:pins_" + shape
			properties.add(PropertyCategories.options, new SectionHeaderProperty("Pins", undefined, id + "_header"))
			this.pinLabels = new PinLabelsProperty(
				(pin) =>
					pinLabel(shape, pin, effectiveParams(this.type, this.symbol.tikzName, this.unlabeledTikzOptions)),
				onChange,
				id
			)
			properties.add(PropertyCategories.options, this.pinLabels)
		}
		this.updateDefaults()
	}

	private get type(): "node" | "path" {
		return this.symbol.isNodeSymbol ? "node" : "path"
	}

	/** Whether an option is in effect without being set on the component, see isDefaultOption */
	private isDefault(option: SymbolOption): boolean {
		return isDefaultOption(this.type, this.symbol.tikzName, option.name)
	}

	/** The value of a number that is drawn. It can also depend on the others, e.g. the inner inputs of a gate. */
	private numberInEffect(key: string): number {
		return this.symbol.numberOf(key, effectiveParams(this.type, this.symbol.tikzName, this.drawnTikzOptions))
	}

	/** A choice between values of one key, or undefined, e.g. for `nocircle`/`emptycircle` */
	private asValueChoice(choice: EnumOption): ValueChoice | undefined {
		const parsed = choice.options.map((option) => parseOption(option.name))
		const key = parsed[0][0]
		if (parsed.some(([other, value]) => other !== key || typeof value === "boolean")) {
			return undefined
		}
		const value = circuitikzValue(this.type, this.symbol.tikzName, key)
		if (value === undefined || parsed.some(([, other]) => other === value)) {
			return { key }
		}
		// written like the offered options, e.g. with "circuitikz/" for a node
		const first = choice.options[0].name
		const name = first.slice(0, first.indexOf(key)) + key + "=" + value
		return { key, circuitikzOption: { name, displayName: `${valueName(key, value)} (CircuiTikZ)` } }
	}

	/** Shows what "default" means for the options that follow the global defaults. Call it when they change. */
	public updateDefaults() {
		this.thickness?.updateHTML()
		for (const property of [...this.texts.keys(), ...this.numbers.keys(), ...this.colors.keys()]) {
			property.updateHTML()
		}
		for (const property of this.switches.keys()) {
			property.updateHTML()
		}
		this.updatePins()
		for (const [property, valueChoice] of this.valueChoices) {
			const inEffect = property.entries.find(
				(entry) => entry.key !== DEFAULT_ENTRY && this.isDefault({ name: entry.key })
			)
			const name = inEffect ? `Default (${inEffect.name.replace(/ \(CircuiTikZ\)$/, "")})` : "Default"
			property.renameEntry(DEFAULT_ENTRY, name)
		}
	}

	/** Shows the rows of the pins that there are: a multiplexer can have any number of them */
	private updatePins() {
		if (!this.pinLabels) {
			return
		}
		const params = effectiveParams(this.type, this.symbol.tikzName, this.unlabeledTikzOptions)
		// a flip-flop only has the pins with a label, but each one can get a label
		const isFlipflop = this.symbol.pinLabels === "flipflop"
		this.pinLabels.showPins(isFlipflop ? Object.keys(FLIPFLOP_PINS) : this.symbol.pinNames([], params))
	}

	/** The switch of an option, if the symbol has it and the option can follow the global defaults */
	public findSwitch(name: string): DefaultableSwitchProperty | undefined {
		for (const [property, option] of this.switches) {
			if (option.name == name) {
				return property
			}
		}
		return undefined
	}

	/** The options which are drawn: set on the component, or in effect through the global defaults */
	public get selected(): SymbolOption[] {
		const selected: SymbolOption[] = []
		for (const [property, option] of this.flags) {
			if (property.value) {
				selected.push(option)
			}
		}
		for (const [property, option] of this.switches) {
			if (property.effective) {
				selected.push(option)
			}
		}
		for (const [property, choice] of this.choices) {
			const key = property.value.key
			if (key != DEFAULT_ENTRY) {
				selected.push(choice.options.find((option) => option.name == key) ?? { name: key })
			} else if (this.valueChoices.has(property)) {
				const inEffect = choice.options.find((option) => this.isDefault(option))
				if (inEffect) {
					selected.push(inEffect)
				}
			}
		}
		return selected
	}

	/**
	 * The options which are set on the component: their key and value like in a save file, and how they are written in
	 * TikZ, sorted by that. An option that is on is written as the library offers it. Without the numbers.
	 */
	private get setOptions(): { key: string; value: OptionValue; written: string }[] {
		const set: { key: string; value: OptionValue; written: string }[] = []
		const add = (name: string) => set.push({ ...toKeyValue(name), written: name })
		for (const [property, option] of this.flags) {
			if (property.value) {
				add(option.name)
			}
		}
		for (const [property, option] of this.switches) {
			if (property.value === true) {
				add(option.name)
			} else if (property.value === false) {
				const { key } = toKeyValue(option.name)
				const value = offValue(option.name)
				// like the "on" option, e.g. with "circuitikz/" for a node
				const [offKey, offText] = switchedOption(key, value)
				const prefix = option.name.slice(0, option.name.indexOf(key))
				set.push({ key, value, written: prefix + (offText === true ? offKey : `${offKey}=${offText}`) })
			}
		}
		for (const property of this.choices.keys()) {
			if (property.value.key != DEFAULT_ENTRY) {
				add(property.value.key)
			}
		}
		if (typeof this.thickness?.value === "number") {
			const [key, value] = [this.thicknessKey, this.thickness.value]
			set.push({ key, value, written: tikzOption(key, value, this.symbol.isNodeSymbol) })
		}
		return set.sort((a, b) =>
			a.written < b.written ? -1
			: a.written > b.written ? 1
			: 0
		)
	}

	/** The numbers which are set on the component, by their keys */
	private get setNumbers(): Record<string, number> {
		const set = [...this.numbers].filter(([property]) => property.value !== null)
		return Object.fromEntries(set.map(([property, { key }]) => [key, property.value]))
	}

	/** The colors which are set on the component, by their keys */
	private get setColors(): Record<string, string> {
		const set = [...this.colors].filter(([property]) => property.value !== null)
		return Object.fromEntries(set.map(([property, { key }]) => [key, property.value]))
	}

	/** The texts which are set on the component, by their keys */
	private get setTexts(): Partial<Record<BlockText, string>> {
		const set = [...this.texts].filter(([property]) => property.value.text !== undefined)
		return Object.fromEntries(set.map(([property, key]) => [key, property.value.text]))
	}

	/** The options which are set, as TikZ options, sorted, then the other ones */
	public get tikzOptions(): string[] {
		return [...this.offeredTikzOptions, ...this.otherTikzOptions]
	}

	/** The options that the drawing could use */
	public get drawnTikzOptions(): string[] {
		return this.otherDrawn ? this.tikzOptions : this.offeredTikzOptions
	}

	private get offeredTikzOptions(): string[] {
		// after the options that set labels, too, e.g. `add async SR`
		const labels = this.pinLabels ? pinLabelOptions(this.symbol.pinLabels, this.pinLabels.labels) : []
		return [...this.unlabeledTikzOptions, ...labels]
	}

	private get unlabeledTikzOptions(): string[] {
		return [...this.untitledTikzOptions, ...blockTextOptions(this.setTexts)]
	}

	/** Without the texts of the user */
	private get untitledTikzOptions(): string[] {
		return [
			...this.setOptions.map((option) => option.written),
			...numberOptions(this.symbol.possibleNumbers, this.setNumbers, this.symbol.isNodeSymbol),
			...Object.entries(this.setColors).map(([key, color]) => tikzOption(key, color, this.symbol.isNodeSymbol)),
		]
	}

	private get otherTikzOptions(): string[] {
		const entries = Object.entries(this.other)
		const isLabel = ([key]: [string, OptionValue]) => OPEN_KEY.test(key)
		return [
			...entries
				.filter((entry) => !isLabel(entry))
				.map(([key, value]) => tikzOption(key, value, this.symbol.isNodeSymbol)),
			// those at other places than the ones of the panel, e.g. outside of a multiplexer
			...labelList("muxdemux", Object.fromEntries(entries.filter(isLabel))),
		]
	}

	private get other(): SavedOptions {
		return this.imported.value
	}

	/** Whether the other options could be drawn the last time */
	public get otherDrawn(): boolean {
		return this.imported.drawn
	}

	/** The options as they are saved, in the order of the TikZ options. Undefined if there are none. */
	public toJson(): SavedOptions | undefined {
		const options = {
			...Object.fromEntries(this.setOptions.map(({ key, value }) => [key, value])),
			...this.setNumbers,
			...this.setColors,
			...this.setTexts,
			...(this.pinLabels ? savedPinLabels(this.symbol.pinLabels, this.pinLabels.labels) : {}),
			...this.other,
		}
		return Object.keys(options).length > 0 ? options : undefined
	}

	/** The other options as text, for messages */
	public get otherDescription(): string {
		return Object.entries(this.other)
			.map(([key, value]) => (value === true ? key : `${key}=${value}`))
			.join(", ")
	}

	/**
	 * Wraps the function which draws the symbol with {@link tikzOptions}. If the drawing code doesn't know the other
	 * options, it is drawn without them.
	 */
	public drawingWithOtherOptions(
		draw: (options: string[]) => NodeDrawing | null
	): (options: string[]) => NodeDrawing | null {
		return (options) => {
			const drawing = draw(options)
			if (options.length > 0 && options.at(-1) === this.otherTikzOptions.at(-1)) {
				this.imported.drawn = drawing !== null
				if (!drawing) {
					return draw(this.offeredTikzOptions)
				}
			}
			return drawing
		}
	}

	/** Sets the options of a save file and no others, without calling `onChange`. Missing ones follow the defaults. */
	public applyJson(saved: SavedOptions = {}) {
		const rest: SavedOptions = { ...saved }
		/** Takes a key and its value out of `rest`, if it is there */
		const take = (key: string, value: OptionValue | undefined) => {
			if (value === undefined || !Object.hasOwn(rest, key) || rest[key] !== value) {
				return false
			}
			delete rest[key]
			return true
		}
		for (const [property, option] of this.flags) {
			property.value = take(...parseOption(option.name))
		}
		for (const [property, option] of this.switches) {
			const [key, onValue] = parseOption(option.name)
			property.value =
				take(key, onValue) ? true
				: take(key, offValue(option.name)) ? false
				: null
		}
		for (const [property] of this.choices) {
			const entry = property.entries.find(
				(entry) => entry.key != DEFAULT_ENTRY && take(...parseOption(entry.key))
			)
			property.value = entry ?? property.entries[0]
		}
		if (this.thickness) {
			const value = rest[this.thicknessKey]
			this.thickness.value = typeof value === "number" ? value : null
			if (typeof value === "number") {
				delete rest[this.thicknessKey]
			}
		}
		for (const [property, { key, zero }] of this.numbers) {
			const value = rest[key]
			// Values that can't be drawn stay in the imported options. So does a 0 that stands for another value.
			const usable =
				typeof value === "number" && isKnownDefault(key, value) && !(value === 0 && zero !== undefined)
			property.value = usable ? value : null
			if (usable) {
				delete rest[key]
			}
		}
		for (const [property, { key }] of this.colors) {
			const color = rest[key]
			// a color that the app doesn't know stays in the imported options
			const usable = typeof color === "string" && toHex(color) !== undefined
			property.value = usable ? color : null
			if (usable) {
				delete rest[key]
			}
		}
		for (const [property, key] of this.texts) {
			const text = takeBlockText(key, rest)
			property.value = text === undefined ? {} : { text }
		}
		if (this.pinLabels) {
			const shape = this.symbol.pinLabels
			const pins = shape === "flipflop" ? Object.keys(FLIPFLOP_PINS) : savedMuxPins(rest)
			this.pinLabels.labels = Object.fromEntries(pins.map((pin) => [pin, takePinLabel(shape, pin, rest)]))
		}
		this.imported.updateValue(rest, false, false)
		this.imported.drawn = true
		this.updateDefaults()
	}
}
