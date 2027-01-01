import { type Feature, readText } from "../feature.ts"
import { header, type Row } from "../rows.ts"

/** The name that TikZ code can refer to, e.g. R1 in `\node (R1) at …`. It can be empty. */
export interface WithName {
	readonly name: string
}

export const tikzName: Feature<WithName> = {
	fields: ["name"],
	read: ({ name }) => ({ name: name ? readText(name, "name") : "" }),
	write: ({ name }) => (name === "" ? {} : { name }),
}

/** names cannot contain punctuation, parentheses and some other symbols */
const INVALID = /[\t\r\n\v.,:;()-]/

/** @param isTaken whether another component has a name */
export const nameRows = ({ name }: WithName, isTaken: (name: string) => boolean): Row<WithName>[] => [
	header("info", "TikZ name", "info:nameHeader"),
	{
		type: "name",
		id: "info:name",
		category: "info",
		label: "Name",
		value: name,
		problem: (text) =>
			text === "" ? ""
			: INVALID.test(text) ? "Contains forbidden characters!"
			: isTaken(text) ? "Name is already taken!"
			: "",
		set: (name) => ({ name }),
	},
]
