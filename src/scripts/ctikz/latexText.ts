// Texts as LaTeX gets them: plain text with formulas in `$…$`, e.g. `Load $R_1$`. Labels and the texts in symbols are
// saved like that. MathJax only knows formulas, so they are converted to draw them.

type Part =
	| { type: "text"; text: string }
	| { type: "math"; text: string }
	/** `{…}` which isn't an argument */
	| { type: "group"; text: string }
	| { type: "command"; name: string; args: string[] }
	/** A backslash with another character than a letter, e.g. `\%` */
	| { type: "symbol"; text: string }
	/** `$`, `{` or `}` without a second one */
	| { type: "loose"; text: string }

const isCommand = /^\\[a-zA-Z]/

/** Where the next token in `chars` is that isn't in braces or escaped, or -1 */
function findOutsideOfBraces(text: string, chars: string, from: number): number {
	const tokens = /\\[^]|[{}$]/g
	tokens.lastIndex = from
	let depth = 0
	for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
		const [token] = match
		if (depth <= 0 && token === chars) return match.index
		if (token === "{") depth++
		if (token === "}") depth--
	}
	return -1
}

/**
 * The $ that ends a formula, or -1. One in braces belongs to a text in the formula: `$\text{a $x$}$`. If a brace is never
 * closed, it is the next $.
 *
 * @param from behind the first $
 */
export function findMathEnd(text: string, from: number): number {
	const end = findOutsideOfBraces(text, "$", from)
	if (end >= 0) return end
	const next = /^(?:\\[^]|[^\\$])*\$/.exec(text.slice(from))
	return next ? from + next[0].length - 1 : -1
}

/** The formula if the whole text is a single one, otherwise null. Also an unfinished one like `$a\$`. */
export function mathOf(text: string): string | null {
	if (!/^\$[^]*\$$/.test(text)) return null
	const end = findMathEnd(text, 1)
	return end < 0 || end === text.length - 1 ? text.slice(1, -1) : null
}

/** The whole text as a single formula. One with formulas in it, like `Load $R_1$`, still looks the same. */
export const madeMath = (text: string): string =>
	`$${partsOf(text).some(({ type }) => type === "math") ? textAsFormula(text) : text}$`

function partsOf(text: string): Part[] {
	const parts: Part[] = []
	let position = 0
	while (position < text.length) {
		const rest = text.slice(position)
		const [token] = /^(?:\\[a-zA-Z]+|\\[^]|[\\{}$]|[^\\{}$]+)/.exec(rest)!
		const inner = position + token.length
		position = inner
		if (token === "$") {
			const end = findMathEnd(text, inner)
			parts.push(end < 0 ? { type: "loose", text: token } : { type: "math", text: text.slice(inner, end) })
			if (end >= 0) position = end + 1
		} else if (token === "{") {
			const end = findOutsideOfBraces(text, "}", inner)
			parts.push(end < 0 ? { type: "loose", text: token } : { type: "group", text: text.slice(inner, end) })
			if (end >= 0) position = end + 1
		} else if (token === "}" || token === "\\") {
			parts.push({ type: "loose", text: token })
		} else if (isCommand.test(token)) {
			const args: string[] = []
			// braces behind \textbf{A} are only a group
			while (args.length === 0 || !TEXT_COMMANDS.test(token)) {
				const start = position + /^\s*/.exec(text.slice(position))![0].length
				const end = text[start] === "{" ? findOutsideOfBraces(text, "}", start + 1) : -1
				if (end < 0) {
					// LaTeX ignores spaces behind a command
					if (args.length === 0) position = start
					break
				}
				args.push(text.slice(start + 1, end))
				position = end + 1
			}
			parts.push({ type: "command", name: token, args })
		} else {
			parts.push({ type: token.startsWith("\\") ? "symbol" : "text", text: token })
		}
	}
	return parts
}

export function hasClosedBraces(text: string): boolean {
	let depth = 0
	for (const [token] of text.matchAll(/\\.|[{}]/gs)) {
		if (token === "{") depth++
		if (token === "}" && --depth < 0) return false
	}
	return depth === 0
}

/** Commands outside of `$…$` whose arguments are texts, of those that somebody could want in a label */
const TEXT_COMMANDS = /^\\(?:ctikztextnot|text(?:bf|it|rm|sf|tt|sl|sc|up|md)?|mbox|hbox)$/
/** Others that LaTeX allows there */
const OTHER_COMMANDS = /^\\(?:textcolor|color|ensuremath|SI|si|qty|unit|num|ang)$/
/** A text can start with a size, like `\small ADC` */
const SIZE = /^\\(?:tiny|scriptsize|footnotesize|small|normalsize|large)(?![a-zA-Z])/

/** Before a character without a backslash of its own: in `\\%`, the backslashes are a line break */
const UNESCAPED = String.raw`(?<=(?:^|[^\\])(?:\\\\)*)`

/** What is wrong with a text, or "": it would stop LaTeX */
export function textProblem(text: string): string {
	if (/(?:^|[^\\])(?:\\\\)*\\$/.test(text)) return "There is nothing after the last \\."
	if (!hasClosedBraces(text)) return "Each { needs a }."
	const special = new RegExp(`${UNESCAPED}[%#&]`).exec(text)
	if (special) return `Write \\${special[0]} instead of ${special[0]}.`
	// also those in the texts of a formula
	if (text.split(new RegExp(`${UNESCAPED}[$]`)).length % 2 === 0) return "Each $ needs a second one."
	return problemOfParts(text.replace(SIZE, ""))
}

function problemOfParts(text: string): string {
	for (const part of partsOf(text)) {
		let problem = ""
		if (part.type === "loose") return "Each $ needs a second one."
		if (part.type === "group") problem = problemOfParts(part.text)
		if (part.type === "command") {
			if (TEXT_COMMANDS.test(part.name)) problem = part.args.map(problemOfParts).find(Boolean) ?? ""
			else if (!OTHER_COMMANDS.test(part.name)) return `${part.name} needs $ around it, e.g. $${part.name}$.`
		}
		const math = part.type === "text" && /[_^]/.exec(part.text)
		if (math) return `${math[0]} needs $ around it, e.g. $Q${math[0]}1$.`
		if (problem) return problem
	}
	return ""
}

/** The text as a formula for MathJax. What is wrong is shown as it is, as far as possible. */
export function textAsFormula(text: string): string {
	return partsOf(text)
		.map((part) => {
			switch (part.type) {
				case "math":
					return `{${part.text}}`
				case "text":
					return `\\text{${part.text.replaceAll("~", "\u00a0")}}`
				case "group":
					return `{${textAsFormula(part.text)}}`
				case "symbol":
					return part.text + " "
				case "loose":
					return part.text === "\\" ? "\\backslash " : `\\${part.text} `
				case "command":
					return commandAsFormula(part.name, part.args)
			}
		})
		.join("")
}

function commandAsFormula(name: string, args: string[]): string {
	const [first, ...others] = args
	if (first === undefined) return name + " "
	if (name === "\\ctikztextnot") return `\\overline{${textAsFormula(first)}}${groups(others)}`
	if (name === "\\textcolor" || name === "\\color") return `${name}{${first}}${groups(others)}`
	// MathJax doesn't know \hbox. It finds the formulas in the texts itself.
	return [name === "\\hbox" ? "\\text" : name, ...args.map((arg) => `{${arg}}`)].join("")
}

const groups = (texts: string[]) => texts.map((text) => `{${textAsFormula(text)}}`).join("")
