import type { Attachment } from "svelte/attachments"
import type { Row } from "../../../model/rows"
import type { Preview } from "../../choicePreviews"

type Type = Row<any>["type"]
export type RowOf<T extends Type> = Extract<Row<any>, { type: T }>

/** What every input gets. It can be used for several components at once. */
export interface InputProps<T extends Type> {
	/** The row of each component */
	rows: readonly RowOf<T>[]
	/** Gets the new fields of each component, by its row. To be used for every step, e.g. of a slider. */
	change: (valuesOf: (row: RowOf<T>) => Record<string, unknown>) => void
	/** What the entries of a choice look like. Null if they can't be shown. */
	preview?: Preview | null
	/** The font size of an entry of a choice in px, if the choice is about font sizes */
	sizeOf?: ((key: string) => number) | null
	/** Marks a pin on the canvas, null for none */
	showPin?: (pin: string | null) => void
	/** The user is finished with the change: it is an undo step */
	finish: () => void
}

/** The value that all rows have, otherwise the other one */
export function shared<Value, Other>(rows: readonly { value: Value }[], otherwise: Other): Value | Other {
	return rows.every(({ value }) => value === rows[0].value) ? rows[0].value : otherwise
}

type Resettable = RowOf<"number" | "switch" | "choice" | "buttons">
/** The reset button of inputs that don't have an own value for "default", as the properties of `Row.svelte` */
export function resetOf<T extends Resettable["type"]>({ rows, change, finish }: InputProps<T>) {
	const all = rows as readonly Resettable[]
	const isStandard = ({ value, standard }: Resettable) =>
		// a length can be converted from another unit
		typeof value === "number" ? Math.abs(value - Number(standard)) < 1e-6 : value === standard
	return {
		isSet: all.some((row) => row.standard !== undefined && !isStandard(row)),
		reset() {
			change((row) => {
				const { standard, set } = row as Resettable
				return standard === undefined ? {} : (set as (value: unknown) => Record<string, unknown>)(standard)
			})
			finish()
		},
	}
}

/** The value that is drawn: the own one, or what the default means */
export const effective = <Value>({ value, inherited }: { value: Value | null; inherited: Value }): Value =>
	value ?? inherited

/** The look of everything that can be typed in */
export const fieldClass =
	"border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive h-7 w-full min-w-0 rounded-md border px-2 outline-none focus-visible:ring-3"

/** Shows a text in a field, but not while the user types there: "0." would become "0" on the way to "0.5" */
export const showUnlessTyping =
	(text: string): Attachment<HTMLInputElement | HTMLTextAreaElement> =>
	(input) => {
		if (document.activeElement !== input) input.value = text
	}
