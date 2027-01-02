// The rows of the properties panel as descriptions: what is shown and which fields a new value changes. How a row looks
// is up to the panel.
import type { PinLabel, SetPinLabel } from "../ctikz/pinLabels.ts"
import type { SavedOptions } from "../save/legacyOptions.ts"
import type { Color } from "./color.ts"

/** What a row is about. The panel decides where it shows each of them, see `ui/panel/tabs.ts`. */
export type Category =
	"place" | "orientation" | "options" | "fill" | "stroke" | "label" | "voltage" | "current" | "text" | "info"

/** The values that can be typed. They can go beyond the slider, which only offers the usual ones. */
export interface TypedLimits {
	min: number
	max: number
	/** whether it is rounded to the steps of the slider, e.g. for the pins of a chip with two sides */
	steps?: boolean
}

/**
 * The largest factor of a size, e.g. of the scale, without a limit of its own. Most are multiples of 1.4 cm: LaTeX stops
 * with "Dimension too large" from about 200 to 400.
 */
export const MAX_FACTOR = 100

/** The largest length in pt without a limit of its own. LaTeX has lengths up to 16383 pt. */
export const MAX_LENGTH = 1000

export interface Slider {
	min: number
	max: number
	step: number
}

export interface ChoiceEntry {
	key: string
	name: string
}

interface RowBase {
	/** With several selected components, the rows with the same ID are one row. "" if it is only for one component. */
	id: string
	category: Category
	label: string
	tooltip?: string
}

/** A row whose value can be changed. `set` returns the new fields of the component. */
interface Editable<Type extends string, Value, Data> extends RowBase {
	type: Type
	value: Value
	/** What the reset button sets. Without one, there is no button. The value null of a `Defaultable` always has it. */
	standard?: Value
	set: (value: Value) => Partial<Data>
}

/** The value null follows the global default, `inherited` is what this means at the moment */
interface Defaultable<Type extends string, Value, Data> extends Editable<Type, Value | null, Data> {
	inherited: Value
}

interface NumberFields {
	slider: Slider
	typed: TypedLimits
}

/**
 * @template Data the fields that the row can change. The rows of a feature are also rows of each component that has it.
 */
export type Row<Data> =
	| (RowBase & { type: "header" })
	| (RowBase & { type: "info"; value: string })
	| (Editable<"switch", boolean | null, Data> & { disabled?: boolean })
	| Defaultable<"defaultSwitch", boolean, Data>
	| (Editable<"choice", string, Data> & { entries: ChoiceEntry[] })
	/** A row of buttons with icons, `name` is the one of the icon */
	| (Editable<"buttons", string, Data> & { entries: ChoiceEntry[] })
	| (Editable<"number", number, Data> & NumberFields & { unit: string })
	| (Defaultable<"defaultNumber", number, Data> & NumberFields)
	| Editable<"color", Color, Data>
	/** An xcolor expression, e.g. `red!50` */
	| Defaultable<"defaultColor", string, Data>
	/** What is wrong with the text is shown, but it is kept */
	| Editable<"labelText", string, Data>
	/** `problem` tells what is wrong with a text, or "". Two components can't have the same text. */
	| (Editable<"name", string, Data> & { problem: (text: string) => string })
	| Editable<"textArea", string, Data>
	/** A text inside of the symbol */
	| (Defaultable<"symbolText", string, Data> & { problem: (text: string) => string })
	/** The labels of the pins. `pins` are the ones that the component has now, there can be labels for others. */
	| (Editable<"pinLabels", Readonly<Record<string, SetPinLabel>>, Data> & {
			pins: string[]
			inherited: (pin: string) => PinLabel
	  })
	/** Options which the panel doesn't offer, they can only be removed */
	| (Editable<"importedOptions", SavedOptions, Data> & { drawn: boolean })

export const header = (category: Category, label: string, id = ""): RowBase & { type: "header" } => ({
	type: "header",
	category,
	label,
	id,
})
