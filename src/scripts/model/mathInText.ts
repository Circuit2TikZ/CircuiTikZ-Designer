export interface TextSection {
	text: string
	type: "text" | "inline"
}

const DELIMITERS = [
	["$", "$"],
	["\\(", "\\)"],
]

/** Whether the character is escaped: with an odd number of backslashes in front of it */
const isEscaped = (text: string, index: number) => (/\\*$/.exec(text.slice(0, index))?.[0].length ?? 0) % 2 === 1

/** The next place of a delimiter which isn't escaped, or -1 */
function find(text: string, delimiter: string, from: number): number {
	let index = text.indexOf(delimiter, from)
	while (index >= 0 && isEscaped(text, index)) index = text.indexOf(delimiter, index + 1)
	return index
}

/** Splits a line of a text into the formulas between $…$ or \(…\) and the texts around them */
export function splitMath(line: string): TextSection[] {
	const sections: TextSection[] = []
	const addText = (text: string) => {
		if (text !== "") {
			// \$ is a dollar sign
			sections.push({ text: text.replace(/\\\$/g, "$").trim(), type: "text" })
		}
	}
	let position = 0
	for (;;) {
		const [first] = DELIMITERS.map(([open, close]) => ({ open, close, start: find(line, open, position) }))
			.filter(({ start }) => start >= 0)
			.sort((a, b) => a.start - b.start)
		const end = first ? find(line, first.close, first.start + first.open.length) : -1
		if (end < 0) {
			addText(line.slice(position))
			return sections
		}
		addText(line.slice(position, first.start))
		sections.push({ text: line.slice(first.start + first.open.length, end), type: "inline" })
		position = end + first.close.length
	}
}
