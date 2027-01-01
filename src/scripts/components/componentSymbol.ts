import type { BlockText } from "../ctikz/blockTexts"
import type { LibraryColor, LibraryComponent, LibraryNumber } from "../ctikz/library"
import { numberOf, pinsOf } from "../ctikz/library"
import type { LabeledShape } from "../ctikz/pinLabels"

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
	possibleNumbers: LibraryNumber[]
	possibleColors: LibraryColor[]
	/** The shape, if its pins have labels */
	pinLabels: LabeledShape | undefined
	possibleTexts: BlockText[]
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

	constructor(public readonly component: LibraryComponent) {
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
		this.possibleNumbers = component.numbers ?? []
		this.possibleColors = component.colors ?? []
		this.pinLabels = component.pinLabels
		this.possibleTexts = component.texts ?? []
	}

	/** The options of a new component: the first one of each choice that can't be empty */
	public get defaultOptions(): SymbolOption[] {
		return this.possibleEnumOptions.filter((choice) => !choice.selectNone).map((choice) => choice.options[0])
	}

	/** The value of a number that is drawn, `params`: the parameters of the drawing */
	public numberOf(key: string, params: Record<string, unknown>): number {
		return numberOf(this.component, key, params)
	}

	/**
	 * The names of the anchors which are offered as pins with the given options
	 *
	 * @param params the parameters of the drawing, for the number of pins
	 */
	public pinNames(options: SymbolOption[], params?: Record<string, unknown>): string[] {
		return pinsOf(
			this.component,
			options.map((option) => option.name),
			params
		)
	}
}
