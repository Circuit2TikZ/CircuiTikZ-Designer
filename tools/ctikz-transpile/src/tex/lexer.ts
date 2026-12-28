import { CAT, ch, SPACE, type Tok } from "./tokens.ts"

/** Catcodes as in plain TeX inside a package file (`@` is a letter). */
export function defaultCatcodes(): Map<string, number> {
	const m = new Map<string, number>()
	for (let i = 0; i < 128; i++) m.set(String.fromCharCode(i), CAT.other)
	for (const c of "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ@") m.set(c, CAT.letter)
	m.set("\\", CAT.escape)
	m.set("{", CAT.bgroup)
	m.set("}", CAT.egroup)
	m.set("$", CAT.math)
	m.set("&", CAT.align)
	m.set("\r", CAT.eol)
	m.set("#", CAT.param)
	m.set("^", CAT.sup)
	m.set("_", CAT.sub)
	m.set("\0", CAT.ignored)
	m.set(" ", CAT.space)
	m.set("\t", CAT.space)
	m.set("%", CAT.comment)
	m.set("~", CAT.active)
	m.set("\x7f", CAT.invalid)
	return m
}

/**
 * Reads a file line by line, like TeX's input stage: trailing spaces are removed, an end-of-line
 * character is appended, and characters are tokenized with the catcodes valid at that moment.
 */
export class FileSource {
	readonly kind = "file"
	readonly name: string
	private lines: string[]
	private lineIdx = -1
	private line = ""
	private pos = 0
	/** N: new line, M: mid line, S: skipping blanks */
	private state: "N" | "M" | "S" = "N"
	private catcode: (c: string) => number
	ended = false
	/** brace depth in the file text, and the line of the last control sequence read at depth 0 */
	private depth = 0
	private commandLine = 0

	constructor(name: string, text: string, catcode: (c: string) => number) {
		this.name = name
		this.lines = text.split(/\r?\n/)
		this.catcode = catcode
	}

	/** File and line for error messages. */
	where(): string {
		return `${this.name}:${this.lineIdx + 1}`
	}

	/**
	 * Where the current top-level command of the file starts: a macro reads its arguments before
	 * it expands, so where() inside it is the line of its last argument.
	 */
	whereCommand(): string {
		return `${this.name}:${this.commandLine || this.lineIdx + 1}`
	}

	/** \endinput: stop after the current line. */
	endInput(): void {
		this.lines.length = this.lineIdx + 1
	}

	private nextLine(): boolean {
		this.lineIdx++
		if (this.lineIdx >= this.lines.length) return false
		this.line = this.lines[this.lineIdx].replace(/[ ]+$/, "") + "\r"
		this.pos = 0
		this.state = "N"
		return true
	}

	next(): Tok | null {
		const t = this.scan()
		if (t?.k === "cs" && this.depth === 0) this.commandLine = this.lineIdx + 1
		else if (t?.k === "ch" && t.cat === CAT.bgroup) this.depth++
		else if (t?.k === "ch" && t.cat === CAT.egroup) this.depth = Math.max(0, this.depth - 1)
		return t
	}

	private scan(): Tok | null {
		for (;;) {
			if (this.ended) return null
			if (this.lineIdx < 0 || this.pos >= this.line.length) {
				if (!this.nextLine()) {
					this.ended = true
					return null
				}
			}
			const c = this.line[this.pos]
			const cat = this.catcode(c)
			switch (cat) {
				case CAT.escape: {
					this.pos++
					if (this.pos >= this.line.length) return { k: "cs", name: "" }
					const d = this.line[this.pos]
					if (this.catcode(d) === CAT.letter) {
						let end = this.pos
						while (end < this.line.length && this.catcode(this.line[end]) === CAT.letter) end++
						const name = this.line.slice(this.pos, end)
						this.pos = end
						this.state = "S"
						return { k: "cs", name }
					}
					this.pos++
					this.state = this.catcode(d) === CAT.space ? "S" : "M"
					return { k: "cs", name: d === "\r" ? "\r" : d }
				}
				case CAT.eol: {
					const st = this.state
					this.pos = this.line.length
					if (st === "N") return { k: "cs", name: "par" }
					if (st === "M") return SPACE
					continue
				}
				case CAT.space:
					this.pos++
					if (this.state === "M") {
						this.state = "S"
						return SPACE
					}
					continue
				case CAT.comment:
					this.pos = this.line.length
					continue
				case CAT.ignored:
					this.pos++
					continue
				case CAT.sup:
					// ^^J style notation (only the two-character form is supported)
					if (this.line[this.pos + 1] === c && this.pos + 2 < this.line.length) {
						const code = this.line.charCodeAt(this.pos + 2)
						const decoded = String.fromCharCode(code < 64 ? code + 64 : code - 64)
						this.line = this.line.slice(0, this.pos) + decoded + this.line.slice(this.pos + 3)
						continue
					}
					this.pos++
					this.state = "M"
					return ch(c, cat)
				case CAT.active:
					this.pos++
					this.state = "M"
					return { k: "cs", name: c, active: true }
				case CAT.invalid:
					throw new Error(`invalid character ${JSON.stringify(c)} at ${this.where()}`)
				default:
					this.pos++
					this.state = "M"
					return ch(c, cat)
			}
		}
	}
}

/** Tokenize a string completely with the given catcodes (used for the prelude and tests). */
export function tokenize(text: string, catcodes: Map<string, number> = defaultCatcodes()): Tok[] {
	const src = new FileSource("<string>", text, (c) => catcodes.get(c) ?? CAT.other)
	const out: Tok[] = []
	for (let t = src.next(); t; t = src.next()) out.push(t)
	return out
}
