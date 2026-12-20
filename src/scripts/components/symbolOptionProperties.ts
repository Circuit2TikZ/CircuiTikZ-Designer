import {
	BooleanProperty,
	ChoiceEntry,
	ChoiceProperty,
	ComponentSymbol,
	EnumOption,
	PropertiesCollection,
	PropertyCategories,
	SectionHeaderProperty,
	SymbolOption,
} from "../internal"

/** The properties for the options of a symbol: a checkbox for each option and a list for each choice */
export class SymbolOptionProperties {
	private readonly flags = new Map<BooleanProperty, SymbolOption>()
	private readonly choices = new Map<ChoiceProperty<ChoiceEntry>, EnumOption>()

	/**
	 * @param properties the properties are added to it
	 * @param onChange is called when the user changes an option
	 */
	constructor(
		private readonly symbol: ComponentSymbol,
		properties: PropertiesCollection,
		onChange: () => void
	) {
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

	/** The selected options as TikZ options, sorted */
	public get tikzOptions(): string[] {
		return this.symbol.optionsToStringArray(this.selected)
	}

	/** The selected options as they are saved, in the order of the TikZ options. Undefined if there are none. */
	public toJson(): string[] | undefined {
		const selected = this.selected
		// sorts them
		this.symbol.optionsToStringArray(selected)
		return selected.length > 0 ? selected.map((option) => option.displayName ?? option.name) : undefined
	}

	/** Selects the options of a save file and no others, without calling `onChange` */
	public applyJson(names: string[] = []) {
		const isSelected = (option: SymbolOption) => options.some((other) => other.name == option.name)
		const options = this.symbol.getOptionsFromSave(names)
		for (const [property, option] of this.flags) {
			property.value = isSelected(option)
		}
		for (const [property, choice] of this.choices) {
			const option = choice.options.find(isSelected)
			property.value = property.entries.find((entry) => entry.key == option?.name) ?? property.entries[0]
		}
	}
}
