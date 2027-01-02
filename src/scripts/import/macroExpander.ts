/**
 * Expands simple LaTeX macros in CircuiTikZ source before it is lexed:
 *
 *   \newcommand{\name}{body}            \newcommand\name{body}
 *   \newcommand{\name}[2]{.. #1 .. #2}  \newcommand{\name}[2][default]{..}   (optional first argument)
 *   \renewcommand / \providecommand / \newcommand* (same forms)
 *   \def\name{body}                     \def\name#1#2{.. #1 .. #2}
 *
 * Definitions are blanked out and every use is replaced by its body. Line breaks are kept and
 * bodies are flattened to one line, so every line keeps its number and diagnostics still point at
 * the right line of the original source. This is not a TeX engine: arguments must be braced
 * groups or single tokens, and delimited \def parameters (\def\a#1.{..}) are not supported.
 */

export interface MacroDefinition {
	name: string
	params: number
	/** Default for the first argument when it's optional (\newcommand{\x}[2][def]{..}). */
	optionalDefault?: string
	body: string
	line: number
	column: number
}

export interface MacroProblem {
	line: number
	column: number
	message: string
}

export interface MacroExpansionResult {
	text: string
	definitions: MacroDefinition[]
	/** Names (without backslash) of macros that were actually used. */
	used: string[]
	problems: MacroProblem[]
}

const MAX_PASSES = 32
/** How much longer the macros can make the source. Without this limit, \def\a{\a\a} freezes the app. */
const MAX_ADDED_LENGTH = 200_000

export function expandMacros(source: string): MacroExpansionResult {
	const problems: MacroProblem[] = []
	const { text: withoutDefs, definitions } = collectDefinitions(source, problems)
	if (definitions.length === 0) return { text: source, definitions, used: [], problems }

	const byName = new Map<string, MacroDefinition>()
	for (const d of definitions) byName.set(d.name, d) // later definitions win, as \renewcommand does

	const used = new Set<string>()
	let text = withoutDefs
	for (let pass = 0; pass < MAX_PASSES; pass++) {
		const expanded = expandOnce(text, byName, used, problems, source.length + MAX_ADDED_LENGTH)
		if (!expanded) {
			problems.push({
				...lineCol(source, 0),
				message: "The macros expand to too much code - a macro probably uses itself. The rest was left as is.",
			})
			return { text, definitions, used: [...used], problems }
		}
		const count = expanded.count
		text = expanded.text
		if (count === 0) return { text, definitions, used: [...used], problems }
	}
	const pos = lineCol(source, 0)
	problems.push({
		line: pos.line,
		column: pos.column,
		message: `Macros still expanding after ${MAX_PASSES} rounds - a macro probably uses itself. The rest was left as is.`,
	})
	return { text, definitions, used: [...used], problems }
}

// ------------------------------------------------------------------------------------------ //

const DEF_COMMANDS = ["\\newcommand", "\\renewcommand", "\\providecommand", "\\def"]

function collectDefinitions(
	source: string,
	problems: MacroProblem[]
): { text: string; definitions: MacroDefinition[] } {
	const definitions: MacroDefinition[] = []
	let out = ""
	let i = 0
	while (i < source.length) {
		// Skip comments: a % to the end of the line (unless escaped).
		if (source[i] === "%" && source[i - 1] !== "\\") {
			const end = source.indexOf("\n", i)
			const stop = end === -1 ? source.length : end
			out += source.slice(i, stop)
			i = stop
			continue
		}
		const cmd =
			source[i] === "\\" ?
				DEF_COMMANDS.find((c) => source.startsWith(c, i) && !isLetter(source[i + c.length]))
			:	undefined
		if (!cmd) {
			out += source[i]
			i++
			continue
		}
		const start = i
		const parsed = cmd === "\\def" ? parseDef(source, i + cmd.length) : parseNewcommand(source, i + cmd.length)
		if (!parsed) {
			const pos = lineCol(source, start)
			problems.push({ ...pos, message: `Couldn't read this ${cmd} definition - left it as is.` })
			out += source[i]
			i++
			continue
		}
		const pos = lineCol(source, start)
		definitions.push({ ...parsed.def, ...pos })
		// Blank the definition but keep its line breaks so later lines keep their numbers.
		out += source.slice(start, parsed.end).replace(/[^\n]/g, " ")
		i = parsed.end
	}
	return { text: out, definitions }
}

type ParsedDef = { def: Omit<MacroDefinition, "line" | "column">; end: number }

function parseNewcommand(src: string, i: number): ParsedDef | null {
	if (src[i] === "*") i++
	i = skipSpaces(src, i)
	let name: string | null
	if (src[i] === "{") {
		const g = readGroup(src, i)
		if (!g) return null
		name = g.content.trim()
		i = g.end
	} else {
		const cs = readControlSequence(src, i)
		if (!cs) return null
		name = cs.name
		i = cs.end
	}
	if (!name || !name.startsWith("\\")) return null
	i = skipSpaces(src, i)
	let params = 0
	let optionalDefault: string | undefined
	if (src[i] === "[") {
		const close = src.indexOf("]", i)
		if (close === -1) return null
		params = parseInt(src.slice(i + 1, close).trim(), 10)
		if (!Number.isFinite(params) || params < 0 || params > 9) return null
		i = skipSpaces(src, close + 1)
		if (src[i] === "[") {
			const g = readBracket(src, i)
			if (!g) return null
			optionalDefault = g.content
			i = skipSpaces(src, g.end)
		}
	}
	const body = readGroup(src, i)
	if (!body) return null
	return { def: { name: name.slice(1), params, optionalDefault, body: body.content }, end: body.end }
}

function parseDef(src: string, i: number): ParsedDef | null {
	i = skipSpaces(src, i)
	const cs = readControlSequence(src, i)
	if (!cs) return null
	i = cs.end
	let params = 0
	while (src[i] === "#" && /[1-9]/.test(src[i + 1] ?? "")) {
		params++
		i += 2
	}
	if (src[i] !== "{") return null // delimited parameters (\def\a#1.{..}) aren't supported
	const body = readGroup(src, i)
	if (!body) return null
	return { def: { name: cs.name.slice(1), params, body: body.content }, end: body.end }
}

/** One round. Undefined if the result is longer than `maxLength`. */
function expandOnce(
	text: string,
	macros: Map<string, MacroDefinition>,
	used: Set<string>,
	problems: MacroProblem[],
	maxLength: number
): { text: string; count: number } | undefined {
	let out = ""
	let count = 0
	let i = 0
	while (i < text.length) {
		if (out.length > maxLength) return undefined
		if (text[i] === "%" && text[i - 1] !== "\\") {
			const end = text.indexOf("\n", i)
			const stop = end === -1 ? text.length : end
			out += text.slice(i, stop)
			i = stop
			continue
		}
		if (text[i] !== "\\") {
			out += text[i]
			i++
			continue
		}
		const cs = readControlSequence(text, i)
		const def = cs ? macros.get(cs.name.slice(1)) : undefined
		if (!cs || !def) {
			const len = cs ? cs.end - i : 1
			out += text.slice(i, i + len)
			i += len
			continue
		}
		let j = cs.end
		const args: string[] = []
		let ok = true
		for (let k = 0; k < def.params; k++) {
			if (k === 0 && def.optionalDefault !== undefined) {
				const at = skipSpaces(text, j)
				if (text[at] === "[") {
					const g = readBracket(text, at)
					if (!g) {
						ok = false
						break
					}
					args.push(g.content)
					j = g.end
				} else {
					args.push(def.optionalDefault)
				}
				continue
			}
			const arg = readArgument(text, j)
			if (!arg) {
				ok = false
				break
			}
			args.push(arg.content)
			j = arg.end
		}
		if (!ok) {
			problems.push({
				...lineCol(text, i),
				message: `\\${def.name} needs ${def.params} argument(s) - left it as is.`,
			})
			out += text.slice(i, cs.end)
			i = cs.end
			continue
		}
		used.add(def.name)
		count++
		let body = def.body.replace(/#([1-9])/g, (m, n) => args[Number(n) - 1] ?? m)
		// Keep line numbers: the body goes on the current line, and line breaks the arguments
		// spanned are re-added after it.
		body = body.replace(/\s*\n\s*/g, " ")
		const consumedBreaks = (text.slice(i, j).match(/\n/g) ?? []).length
		// TeX keeps a body's last control word as its own token; as text, "\draw" followed by "x"
		// would read as "\drawx", so separate them.
		if (/\\[A-Za-z@]+$/.test(body) && isLetter(text[j])) body += " "
		out += body + "\n".repeat(consumedBreaks)
		i = j
	}
	return { text: out, count }
}

// ------------------------------------------------------------------------------------------ //
// Small readers
// ------------------------------------------------------------------------------------------ //

function isLetter(ch: string | undefined): boolean {
	return !!ch && /[A-Za-z@]/.test(ch)
}

function skipSpaces(src: string, i: number): number {
	while (i < src.length && (src[i] === " " || src[i] === "\t" || src[i] === "\r" || src[i] === "\n")) i++
	return i
}

/** `\name` (letters) or `\x` (one non-letter). */
function readControlSequence(src: string, i: number): { name: string; end: number } | null {
	if (src[i] !== "\\") return null
	let j = i + 1
	if (isLetter(src[j])) {
		while (isLetter(src[j])) j++
	} else if (j < src.length) {
		j++
	} else {
		return null
	}
	return { name: src.slice(i, j), end: j }
}

/** A balanced `{...}` group starting at i. */
function readGroup(src: string, i: number): { content: string; end: number } | null {
	if (src[i] !== "{") return null
	let depth = 0
	for (let j = i; j < src.length; j++) {
		if (src[j] === "\\") {
			j++
			continue
		}
		if (src[j] === "{") depth++
		else if (src[j] === "}") {
			depth--
			if (depth === 0) return { content: src.slice(i + 1, j), end: j + 1 }
		}
	}
	return null
}

/** A `[...]` optional argument starting at i (braces inside are respected). */
function readBracket(src: string, i: number): { content: string; end: number } | null {
	if (src[i] !== "[") return null
	let depth = 0
	for (let j = i + 1; j < src.length; j++) {
		if (src[j] === "{") depth++
		else if (src[j] === "}") depth--
		else if (src[j] === "]" && depth === 0) return { content: src.slice(i + 1, j), end: j + 1 }
	}
	return null
}

/** One macro argument: a braced group, a control sequence, or a single character. */
function readArgument(src: string, i: number): { content: string; end: number } | null {
	const at = skipSpaces(src, i)
	if (at >= src.length) return null
	if (src[at] === "{") return readGroup(src, at)
	if (src[at] === "\\") {
		const cs = readControlSequence(src, at)
		return cs ? { content: cs.name, end: cs.end } : null
	}
	return { content: src[at], end: at + 1 }
}

function lineCol(src: string, offset: number): { line: number; column: number } {
	let line = 1
	let lastBreak = -1
	for (let i = 0; i < offset && i < src.length; i++) {
		if (src[i] === "\n") {
			line++
			lastBreak = i
		}
	}
	return { line, column: offset - lastBreak }
}
