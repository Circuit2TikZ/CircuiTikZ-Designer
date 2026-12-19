import { existsSync, readFileSync } from "node:fs"
import { MANUAL_FILE } from "./source.ts"

// Reads the component list of the CircuiTikZ manual: \circuitdesc and \circuitdescbip in its list of components.

export interface ManualEntry {
	type: "node" | "path"
	/** the name in \node[…] or to[…], for path components also the other names */
	names: string[]
	description: string
	/** \circuitdesc* */
	fillable: boolean
	/** the anchors which the manual shows */
	anchors: string[]
	section: string
	subsection: string
}

/** The content of the group that starts at text[i], and the index after it. Braces inside of it are skipped. */
function group(text: string, i: number, open: string, close: string): [string, number] {
	let depth = 0
	for (let j = i; j < text.length; j++) {
		if (text[j] === "\\") j++
		else if (text[j] === close && depth === 1) return [text.slice(i + 1, j), j + 1]
		else if (text[j] === open || text[j] === "{") depth++
		else if (text[j] === "}") depth--
	}
	throw new Error(`unbalanced ${open} in the manual: ${text.slice(i, i + 60)}`)
}

const spaces = (s: string) => s.replace(/\s+/g, " ").trim()

/** The description as plain text */
function plain(tex: string): string {
	const text = spaces(
		tex
			.replace(/\\footnotemark(\\ )?/g, "")
			.replace(/\s*\(use \\texttt.*$|; use \\texttt.*$/, "")
			.replace(/\\textsc\{([^}]*)\}/g, (_, s: string) => s.toUpperCase())
			.replace(/\\(texttt|emph|textbf)\{([^}]*)\}/g, "$2")
			.replace(/\\scshape\s*/g, "")
			.replace(/``|''/g, '"')
			.replace(/\$\\pi\$/g, "PI")
			.replace(/\\ /g, " ")
	).replace(/\.$/, "")
	return text[0].toUpperCase() + text.slice(1)
}

export function readManual(): ManualEntry[] {
	if (!existsSync(MANUAL_FILE)) throw new Error(`${MANUAL_FILE} is missing, run "npm run ctikz:setup"`)
	const all = readFileSync(MANUAL_FILE, "utf8").replace(/(^|[^\\])%.*$/gm, "$1")
	const start = all.indexOf("\\section{The components: list}")
	const end = all.indexOf("\\section{", start + 10)
	if (start < 0 || end < 0) throw new Error("the manual has no section with the list of components")
	const text = all.slice(start, end)

	const entries: ManualEntry[] = []
	let section = ""
	let subsection = ""
	for (const m of text.matchAll(/\\(circuitdesc(?:bip)?)(?![a-zA-Z])|\\(sub(?:sub)?section)\{/g)) {
		let i = m.index + m[0].length
		if (m[2]) {
			const title = spaces(group(text, i - 1, "{", "}")[0])
			if (m[2] === "subsection") [section, subsection] = [title, ""]
			else subsection = title
			continue
		}
		const next = () => {
			while (/\s/.test(text[i])) i++
			return text[i]
		}
		const argument = (open: string, close: string) => {
			if (next() !== open) return undefined
			const [content, after] = group(text, i, open, close)
			i = after
			return content
		}
		const fillable = next() === "*"
		if (fillable) i++
		// the width of the example, or the shape
		argument("[", "]")
		const name = argument("{", "}")
		// the shape for the class, if it is different
		if (next() === "<") i = text.indexOf(">", i) + 1
		const [description, third] = [argument("{", "}"), argument("{", "}")]
		if (name === undefined || description === undefined || third === undefined)
			throw new Error(`unexpected arguments in the manual: ${text.slice(m.index, m.index + 80)}`)
		// name/angle/distance
		const anchors = [argument("(", ")"), argument("[", "]")].flatMap((list) =>
			(list ?? "").split(",").map((anchor) => spaces(anchor.split("/")[0]))
		)
		const type = m[1] === "circuitdescbip" ? "path" : "node"
		entries.push({
			type,
			// a comma in the first name: an example of an option
			names: [spaces(name), ...(type === "path" ? third.split(",").map(spaces) : [])].filter(Boolean),
			description: plain(description),
			fillable,
			anchors: Array.from(new Set(anchors.filter(Boolean))),
			section,
			subsection,
		})
	}
	return entries
}
