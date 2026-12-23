import type { LibraryComponent } from "../ctikz/library"
import { pinsOf } from "../ctikz/library"
import { parseOption, SavedOptions } from "../internal"

export type SymbolOption = {
	name: string
	displayName?: string
	selected?: boolean
}

export type EnumOption = {
	options: SymbolOption[]
	selectNone: boolean
	displayName: string
}

/** A component of the library: what it is called and which options and pins it has, from the generated component list. */
export class ComponentSymbol {
	possibleOptions: SymbolOption[]
	possibleEnumOptions: EnumOption[]
	fillable: boolean

	/**
	 * what the component is called
	 */
	displayName: string
	/**
	 * the tikz id
	 */
	tikzName: string
	/**
	 * in which group the symbol is located
	 */
	groupName: string

	isNodeSymbol: boolean

	constructor(private component: LibraryComponent) {
		this.isNodeSymbol = component.type == "node"
		this.tikzName = component.id
		this.displayName = component.name
		this.groupName = component.group
		this.fillable = component.fillable

		const toSymbolOption = ({ name, displayName }: SymbolOption): SymbolOption => ({ name, displayName })
		this.possibleOptions = component.options.map(toSymbolOption)
		this.possibleEnumOptions = component.choices.map(({ displayName, selectNone, options }) => ({
			displayName,
			selectNone,
			options: options.map(toSymbolOption),
		}))
	}

	/** The options of a new component: the first one of each choice that can't be empty */
	public get defaultOptions(): SymbolOption[] {
		return this.possibleEnumOptions.filter((choice) => !choice.selectNone).map((choice) => choice.options[0])
	}

	/** The names of the anchors which are offered as pins with the given options */
	public pinNames(options: SymbolOption[]): string[] {
		return pinsOf(
			this.component,
			options.map((option) => option.name)
		)
	}

	public optionsToStringArray(options: SymbolOption[]) {
		return options
			.sort((a, b) => {
				if (a.name < b.name) {
					return -1
				} else if (a.name > b.name) {
					return 1
				}
				return 0
			})
			.map((option) => {
				return option.name
			})
	}

	/** Every option of this symbol, also the ones in the choices. */
	private get allOptions(): SymbolOption[] {
		return [...this.possibleOptions, ...this.possibleEnumOptions.flatMap((choice) => choice.options)]
	}

	/** The options in a save file, and the ones that this symbol doesn't offer */
	public getOptionsFromSave(saved: SavedOptions): { options: SymbolOption[]; other: SavedOptions } {
		const result: SymbolOption[] = []
		const other: SavedOptions = {}
		for (const [key, value] of Object.entries(saved)) {
			const found = this.allOptions.find((option) => {
				const [optionKey, optionValue] = parseOption(option.name)
				return optionKey === key && optionValue === value
			})
			if (found) {
				result.push(found)
			} else {
				other[key] = value
			}
		}
		return { options: result, other }
	}
}
