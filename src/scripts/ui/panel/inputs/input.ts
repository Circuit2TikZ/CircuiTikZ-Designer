import type { Attachment } from "svelte/attachments"
import type { Row } from "../../../model/rows"

type Type = Row<any>["type"]
export type RowOf<T extends Type> = Extract<Row<any>, { type: T }>

/** What every input gets. It can be used for several components at once. */
export interface InputProps<T extends Type> {
	/** The row of each component */
	rows: readonly RowOf<T>[]
	/** Gets the new fields of each component, by its row. To be used for every step, e.g. of a slider. */
	change: (valuesOf: (row: RowOf<T>) => Record<string, unknown>) => void
	/** The user is finished with the change: it is an undo step */
	finish: () => void
}

/** The value that all rows have, otherwise the other one */
export function shared<Value, Other>(rows: readonly { value: Value }[], otherwise: Other): Value | Other {
	return rows.every(({ value }) => value === rows[0].value) ? rows[0].value : otherwise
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
