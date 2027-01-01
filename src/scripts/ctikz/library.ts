/** The types of the component list in src/generated/ctikz/library.ts */
import type { SavedOptions } from "../save/legacyOptions.ts"
import type { BlockText } from "./blockTexts.ts"
import { numberOptions } from "./optionSwitches.ts"
import { type LabeledShape, labeledPins, labelList } from "./pinLabels.ts"

export interface LibraryOption {
	/** the TikZ option, as it is exported */
	name: string
	displayName?: string
	/** pins which are only offered with this option, or not anymore */
	addPins?: string[]
	subPins?: string[]
}

/** Options of which only one can be active */
export interface LibraryChoice {
	displayName: string
	/** whether none of the options is a choice, too */
	selectNone: boolean
	options: LibraryOption[]
}

/** A number of a component, e.g. how many inputs a logic gate has */
export interface LibraryNumber {
	/** the key in save files: the parameter of the drawing, relative to /tikz/circuitikz, e.g. "blocks/gridnode/gridlines" */
	key: string
	/** the TikZ key that sets it, if it is another one, e.g. "gridlines" */
	name?: string
	/** the TikZ key that takes it in a list, e.g. "muxdemux def" for `muxdemux def={NL=2, NR=1}` */
	list?: string
	displayName: string
	/** for the slider of the panel. Larger values can be typed, and others are possible in files. */
	min: number
	max: number
	step: number
	/** the smallest and the largest value that can be typed, if they aren't the usual ones: LaTeX fails beyond them or draws the same */
	limits?: [number, number]
	/** what the value 0 stands for: a number or another key */
	zero?: number | string
	/** CircuiTikZ's own value */
	default: number
}

/** A color of a part of a component, e.g. of the segments of a display that are on */
export interface LibraryColor {
	/** the key in save files: the parameter of the drawing, relative to /tikz/circuitikz. Its value is an xcolor expression. */
	key: string
	displayName: string
}

export interface LibraryComponent {
	type: "node" | "path"
	/** CircuiTikZ's name, e.g. "nmos" or "american resistor" */
	id: string
	name: string
	/** other words for it that the search finds */
	aliases?: string[]
	group: string
	fillable: boolean
	/**
	 * The names of the anchors that are offered as pins. The ends of a path component are not in the list. A name with a
	 * key, e.g. "in {number inputs}", stands for the pins "in 1", "in 2", … up to this number.
	 */
	pins: string[]
	options: LibraryOption[]
	choices: LibraryChoice[]
	numbers?: LibraryNumber[]
	colors?: LibraryColor[]
	/** the shape, if its pins have labels, see pinLabels.ts */
	pinLabels?: LabeledShape
	/** the texts inside of it that can be set, see blockTexts.ts */
	texts?: BlockText[]
}

/** A button of the library for a component with labels of its pins or with numbers. It is saved and exported like the component. */
export interface LibraryPreset {
	/** the component */
	id: string
	name: string
	/** like in save files */
	options: SavedOptions
}

/** The options of a preset as TikZ options */
export function presetOptions(
	{ pinLabels, numbers }: { pinLabels?: LabeledShape; numbers?: LibraryNumber[] },
	options: SavedOptions
): string[] {
	return pinLabels ?
			labelList(pinLabels, options)
		:	numberOptions(numbers ?? [], options as Record<string, number>, true)
}

/** The parameters of a drawing by their keys, see PreparedShape */
type Params = Record<string, unknown>

/**
 * The value of a number that is in effect
 *
 * @param params the parameters of the drawing. CircuiTikZ's own values are used for missing ones.
 */
export function numberOf(component: LibraryComponent, key: string, params: Params = {}): number {
	const number = component.numbers?.find((number) => number.key === key)
	const value = Number(params[key] ?? number?.default ?? 0)
	if (value !== 0 || number?.zero === undefined) {
		return value
	}
	return typeof number.zero === "number" ? number.zero : numberOf(component, number.zero, params)
}

/** The names of the pins "in 1", "in 2", … that a name with a key, e.g. "in {number inputs}", stands for */
function countedPins(component: LibraryComponent, name: string, params?: Params): string[] {
	const [, before, key] = /^(.*)\{(.*)\}$/.exec(name) ?? []
	if (key === undefined) {
		return [name]
	}
	const [least, most] = component.numbers?.find((number) => number.key === key)?.limits ?? [0, Infinity]
	const count = Math.min(Math.max(numberOf(component, key, params), least), most)
	return Array.from({ length: count }, (_, i) => `${before}${i + 1}`)
}

/**
 * The pins of a component with the given options
 *
 * @param params the parameters of the drawing, for the number of pins
 */
export function pinsOf(component: LibraryComponent, optionNames: string[], params?: Params): string[] {
	const all = [...component.options, ...component.choices.flatMap((choice) => choice.options)]
	const active = all.filter((option) => optionNames.includes(option.name))
	const removed = new Set(active.flatMap((option) => option.subPins ?? []))
	const listed =
		component.pinLabels === "flipflop" && params ?
			labeledPins(params)
		:	component.pins.flatMap((name) => countedPins(component, name, params))
	const pins = [...listed, ...active.flatMap((option) => option.addPins ?? [])]
	return Array.from(new Set(pins)).filter((pin) => !removed.has(pin))
}
