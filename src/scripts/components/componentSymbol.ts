import type { LibraryComponent } from "../ctikz/library"
import { pinsOf } from "../ctikz/library"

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
}
