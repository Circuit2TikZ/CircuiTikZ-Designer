import type { NodeDrawing } from "../ctikz/nodeDrawing"
import { OPTIONS } from "../../generated/ctikz/options"
import {
	BooleanProperty,
	ChoiceEntry,
	ChoiceProperty,
	ComponentSymbol,
	EnumOption,
	InfoProperty,
	OptionValue,
	parseOption,
	PropertiesCollection,
	PropertyCategories,
	SavedOptions,
	SectionHeaderProperty,
	SymbolOption,
} from "../internal"

/** The properties for the options of a symbol: a checkbox for each option and a list for each choice */
export class SymbolOptionProperties {
	private readonly flags = new Map<BooleanProperty, SymbolOption>()
	private readonly choices = new Map<ChoiceProperty<ChoiceEntry>, EnumOption>()
	/**
	 * Options of the save file that the panel doesn't offer, e.g. from a newer version of the app. They are saved again,
	 * exported and drawn, if the drawing code knows them.
	 */
	private other: SavedOptions = {}
	/** Whether the other options could be drawn the last time */
	public otherDrawn = true
	private otherInfo: InfoProperty

	/**
	 * @param properties the properties are added to it
	 * @param onChange is called when the user changes an option
	 */
	private readonly properties: PropertiesCollection

	constructor(
		private readonly symbol: ComponentSymbol,
		properties: PropertiesCollection,
		onChange: () => void
	) {
		this.otherInfo = new InfoProperty("Other options", "", "Options of the file that this version can't change")
		this.properties = properties
		if (symbol.possibleOptions.length == 0 && symbol.possibleEnumOptions.length == 0) {
			return
		}
		properties.add(PropertyCategories.options, new SectionHeaderProperty("Options", undefined, "options:header"))
		for (const option of symbol.possibleOptions) {
			const property = new BooleanProperty(
				option.displayName ?? option.name,
				false,
				false,
				undefined,
				"options:option" + option.name
			)
			property.addChangeListener((ev) => onChange())
			this.flags.set(property, option)
			properties.add(PropertyCategories.options, property)
		}
		for (const choice of symbol.possibleEnumOptions) {
			const entries: ChoiceEntry[] = choice.selectNone ? [{ key: "-", name: "--default--" }] : []
			for (const option of choice.options) {
				entries.push({ key: option.name, name: option.displayName ?? option.name })
			}
			const property = new ChoiceProperty(
				choice.displayName,
				entries,
				entries[0],
				undefined,
				"options:enum_" + choice.displayName
			)
			property.addChangeListener((ev) => onChange())
			this.choices.set(property, choice)
			properties.add(PropertyCategories.options, property)
		}
	}

	/** The checkbox of an option, if the symbol has it */
	public findFlag(name: string): BooleanProperty | undefined {
		for (const [property, option] of this.flags) {
			if (option.name == name) {
				return property
			}
		}
		return undefined
	}

	public get selected(): SymbolOption[] {
		const selected: SymbolOption[] = []
		for (const [property, option] of this.flags) {
			if (property.value) {
				selected.push(option)
			}
		}
		for (const [property, choice] of this.choices) {
			if (property.value.key != "-") {
				selected.push(choice.options.find((option) => option.name == property.value.key))
			}
		}
		return selected
	}

	/** The selected options as TikZ options, sorted, then the other ones */
	public get tikzOptions(): string[] {
		return [...this.offeredTikzOptions, ...this.otherTikzOptions]
	}

	private get offeredTikzOptions(): string[] {
		return this.symbol.optionsToStringArray(this.selected)
	}

	private get otherTikzOptions(): string[] {
		return Object.entries(this.other).map(([key, value]) => tikzOption(key, value, this.symbol.isNodeSymbol))
	}

	/** The options as they are saved, in the order of the TikZ options. Undefined if there are none. */
	public toJson(): SavedOptions | undefined {
		const options = { ...Object.fromEntries(this.offeredTikzOptions.map(parseOption)), ...this.other }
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
				this.otherDrawn = drawing !== null
				if (!drawing) {
					const info = this.otherDescription + " (not drawn)"
					this.otherInfo.updateValue(info, true, false)
					return draw(this.offeredTikzOptions)
				}
			}
			return drawing
		}
	}

	/** The options that the drawing could use */
	public get drawnTikzOptions(): string[] {
		return this.otherDrawn ? this.tikzOptions : this.offeredTikzOptions
	}

	/** Selects the options of a save file and no others, without calling `onChange` */
	public applyJson(saved: SavedOptions = {}) {
		const isSelected = (option: SymbolOption) => options.some((other) => other.name == option.name)
		const { options, other } = this.symbol.getOptionsFromSave(saved)
		this.other = other
		this.otherDrawn = true
		if (Object.keys(other).length > 0) {
			this.otherInfo.updateValue(this.otherDescription, true, false)
			if (![...this.properties.values()].flat().includes(this.otherInfo)) {
				this.properties.add(PropertyCategories.info, this.otherInfo)
			}
		}
		for (const [property, option] of this.flags) {
			property.value = isSelected(option)
		}
		for (const [property, choice] of this.choices) {
			const option = choice.options.find(isSelected)
			property.value = property.entries.find((entry) => entry.key == option?.name) ?? property.entries[0]
		}
	}
}

/**
 * An option as it is written in TikZ code. Keys are relative to /tikz/circuitikz, then /tikz, like in `to[…]`, so the
 * options of nodes need "circuitikz/" if there is no /tikz key with this name.
 */
export function tikzOption(key: string, value: OptionValue, isNode: boolean): string {
	const fullKey =
		isNode && !(OPTIONS.handlers["/tikz/" + key] && !OPTIONS.handlers["/tikz/circuitikz/" + key]) ?
			"circuitikz/" + key
		:	key
	if (value === true) {
		return fullKey
	}
	const text = String(value)
	return fullKey + "=" + (/[,=\[\]{}]/.test(text) ? `{${text}}` : text)
}
