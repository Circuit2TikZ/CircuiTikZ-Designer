import { isNum, numeric, op, str, type Op, type V } from "../ir.ts"
import { formatNum, TexError, valueToks, type Engine } from "../tex/engine.ts"
import { CAT, toksToString, type Tok } from "../tex/tokens.ts"

// pgfmath, natively. The expression is expanded completely first (registers stay as tokens and
// are read as values), then parsed with pgfmath's precedences. Lengths are in pt.

const UNITS: Record<string, number> = {
	pt: 1,
	pc: 12,
	in: 72.27,
	bp: 72.27 / 72,
	cm: 72.27 / 2.54,
	mm: 72.27 / 25.4,
	dd: 1238 / 1157,
	cc: (12 * 1238) / 1157,
	sp: 1 / 65536,
	em: 10,
	ex: 4.30554,
	px: 72.27 / 96,
}

type Item = { t: "num"; v: V } | { t: "op"; s: string } | { t: "id"; s: string } | { t: "(" } | { t: ")" } | { t: "," }

/** Turn the expanded tokens into parser items. */
function lex(e: Engine, input: Tok[]): Item[] {
	let toks = input
	const out: Item[] = []
	let i = 0
	const isCh = (t: Tok | undefined, re: RegExp) => t !== undefined && t.k === "ch" && re.test(t.c)
	const letters = (): string => {
		let s = ""
		while (i < toks.length && isCh(toks[i], /[A-Za-z]/) && (toks[i] as { cat: number }).cat !== CAT.param)
			s += (toks[i++] as { c: string }).c
		return s
	}
	/** \dimexpr / \numexpr: e-TeX scans its own expression from the remaining tokens */
	const texExpr = (kind: "int" | "dimen"): V => {
		const end: Tok = { k: "mark", run: () => {}, label: "pgfmath-expr-end" }
		e.pushToks([...toks.slice(i), end])
		const v = e.scanExpr(kind)
		const rest: Tok[] = []
		for (let t = e.needTok(); t !== end; t = e.needTok()) rest.push(t)
		toks = [...toks.slice(0, i), ...rest]
		return v
	}
	/** \wd<box> and friends; the box is a \chardef'd number */
	const boxDim = (dim: "wd" | "ht" | "dp"): V => {
		const b = toks[i++]
		const bm = b && e.meaningOf(b)
		const idx = bm?.t === "chardef" ? bm.v : Number(b && b.k === "ch" ? b.c : NaN)
		const box = e.st.boxes.get(idx)
		return box ? box[dim] : 0
	}
	/** a unit or a register right after a number multiplies it */
	const afterNumber = (v: V): V => {
		while (i < toks.length && toks[i].k === "ch" && (toks[i] as { cat: number }).cat === CAT.space) i++
		const t = toks[i]
		if (t && t.k === "cs") {
			const r = regValue(e, t)
			if (r !== undefined) {
				i++
				return op("*", v, r)
			}
			const m = e.meaningOf(t)
			if (m?.t === "prim" && (m.name === "wd" || m.name === "ht" || m.name === "dp")) {
				i++
				return op("*", v, boxDim(m.name))
			}
		}
		if (isCh(t, /[a-z]/)) {
			const save = i
			const w = letters()
			for (const [u, f] of Object.entries(UNITS)) if (w === u) return op("*", v, f)
			// `e` notation: 1e-3
			if (w === "e" && isCh(toks[i], /[-+0-9]/)) {
				let s = ""
				if (isCh(toks[i], /[-+]/)) s += (toks[i++] as { c: string }).c
				while (isCh(toks[i], /[0-9]/)) s += (toks[i++] as { c: string }).c
				return op("*", v, Math.pow(10, Number(s)))
			}
			i = save
		}
		return v
	}
	while (i < toks.length) {
		const t = toks[i]
		if (t.k === "sym") {
			i++
			out.push({ t: "num", v: afterNumber(numeric(t.v)) })
			continue
		}
		if (t.k === "cs") {
			i++
			const r = regValue(e, t)
			if (r !== undefined) {
				out.push({ t: "num", v: r })
				continue
			}
			const m = e.meaningOf(t)
			if (m?.t === "prim" && m.name === "relax") continue
			if (m?.t === "prim" && (m.name === "wd" || m.name === "ht" || m.name === "dp")) {
				out.push({ t: "num", v: afterNumber(boxDim(m.name)) })
				continue
			}
			if (m?.t === "prim" && (m.name === "dimexpr" || m.name === "numexpr")) {
				out.push({ t: "num", v: afterNumber(texExpr(m.name === "dimexpr" ? "dimen" : "int")) })
				continue
			}
			throw new TexError(`pgfmath: cannot use \\${t.name} in an expression at ${e.where()}`)
		}
		if (t.k !== "ch") throw new TexError("pgfmath: unexpected token")
		if (t.cat === CAT.space) {
			i++
			continue
		}
		if (/[0-9.]/.test(t.c)) {
			let s = ""
			while (isCh(toks[i], /[0-9.]/)) s += (toks[i++] as { c: string }).c
			out.push({ t: "num", v: afterNumber(s === "." ? 0 : parseFloat(s)) })
			continue
		}
		if (/[A-Za-z]/.test(t.c)) {
			let id = letters()
			// function names may end in digits (atan2)
			while (isCh(toks[i], /[0-9]/) && toks[i + 1]?.k === "ch" && (toks[i + 1] as { c: string }).c === "(")
				id += (toks[i++] as { c: string }).c
			out.push({ t: "id", s: id })
			continue
		}
		// height("<text>")
		if (t.c === '"') {
			const end = toks.findIndex((x, j) => j > i && isCh(x, /"/))
			if (end < 0) throw new TexError(`pgfmath: unclosed string at ${e.where()}`)
			const parts: V[] = []
			for (const x of toks.slice(i + 1, end)) {
				const last = parts.at(-1)
				if (x.k === "sym") parts.push(x.v)
				else if (last !== undefined && !isNum(last) && last.k === "str")
					parts[parts.length - 1] = str(last.v + toksToString([x]))
				else parts.push(str(toksToString([x])))
			}
			i = end + 1
			out.push({ t: "num", v: op("textheight", ...parts) })
			continue
		}
		i++
		if (t.cat === CAT.bgroup || t.c === "(") out.push({ t: "(" })
		else if (t.cat === CAT.egroup || t.c === ")") out.push({ t: ")" })
		else if (t.c === ",") out.push({ t: "," })
		else {
			// two-character operators
			const n = toks[i]
			const two = n && n.k === "ch" ? t.c + n.c : ""
			if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
				i++
				out.push({ t: "op", s: two })
			} else out.push({ t: "op", s: t.c })
		}
	}
	return out
}

function regValue(e: Engine, t: Tok): V | undefined {
	const m = e.meaningOf(t)
	if (!m) return undefined
	if (m.t === "reg" && m.kind !== "toks") return e.getReg(m.kind, m.idx)
	if (m.t === "chardef") return m.v
	return undefined
}

const FUNCS: Record<string, Op> = {
	sin: "sin",
	cos: "cos",
	tan: "tan",
	asin: "asin",
	acos: "acos",
	atan: "atan",
	atan2: "atan2",
	sqrt: "sqrt",
	abs: "abs",
	mod: "mod",
	max: "max",
	min: "min",
	int: "trunc",
	round: "round",
	floor: "floor",
	ceil: "ceil",
	pow: "pow",
}

class Parser {
	private i = 0
	private items: Item[]
	constructor(items: Item[]) {
		this.items = items
	}

	private peek(): Item | undefined {
		return this.items[this.i]
	}
	private isOp(s: string): boolean {
		const p = this.peek()
		return p !== undefined && p.t === "op" && p.s === s
	}

	parse(): V {
		let v = this.ternary()
		// an unmatched ")" closes everything before it as if it were bracketed, like pgfmath:
		// `1+2)*3` is 9 (the xor ports end in "… / sin(a))", the rotary switch anchors have
		// "…*cos(\myangle))+#2*\radius")
		while (this.peek()?.t === ")") {
			this.i++
			if (this.i >= this.items.length) break
			this.items = [{ t: "num", v }, ...this.items.slice(this.i)]
			this.i = 0
			v = this.ternary()
		}
		if (this.i < this.items.length) throw new TexError(`pgfmath: unexpected ${JSON.stringify(this.peek())}`)
		return v
	}

	private ternary(): V {
		const c = this.or()
		if (this.isOp("?")) {
			this.i++
			const a = this.ternary()
			if (!this.isOp(":")) throw new TexError("pgfmath: missing : in ?:")
			this.i++
			const b = this.ternary()
			return op("?:", c, a, b)
		}
		return c
	}
	private or(): V {
		let v = this.and()
		while (this.isOp("||")) {
			this.i++
			v = op("||", v, this.and())
		}
		return v
	}
	private and(): V {
		let v = this.eq()
		while (this.isOp("&&")) {
			this.i++
			v = op("&&", v, this.eq())
		}
		return v
	}
	private eq(): V {
		let v = this.rel()
		for (;;) {
			if (this.isOp("==") || this.isOp("=") || this.isOp("!=")) {
				const s = (this.items[this.i++] as { s: string }).s
				v = op(s === "!=" ? "!=" : "==", v, this.rel())
			} else return v
		}
	}
	private rel(): V {
		let v = this.add()
		for (;;) {
			const p = this.peek()
			if (p && p.t === "op" && ["<", ">", "<=", ">="].includes(p.s)) {
				this.i++
				v = op(p.s as Op, v, this.add())
			} else return v
		}
	}
	private add(): V {
		let v = this.mul()
		for (;;) {
			if (this.isOp("+")) {
				this.i++
				v = op("+", v, this.mul())
			} else if (this.isOp("-")) {
				this.i++
				v = op("-", v, this.mul())
			} else return v
		}
	}
	private mul(): V {
		let v = this.pow()
		for (;;) {
			if (this.isOp("*")) {
				this.i++
				v = op("*", v, this.pow())
			} else if (this.isOp("/")) {
				this.i++
				v = op("/", v, this.pow())
			} else return v
		}
	}
	private pow(): V {
		const v = this.unary()
		if (this.isOp("^")) {
			this.i++
			return op("pow", v, this.pow())
		}
		return v
	}
	private unary(): V {
		if (this.isOp("-")) {
			this.i++
			return op("neg", this.unary())
		}
		if (this.isOp("+")) {
			this.i++
			return this.unary()
		}
		if (this.isOp("!")) {
			this.i++
			return op("!", this.unary())
		}
		return this.primary()
	}
	private primary(): V {
		const p = this.items[this.i++]
		if (!p) throw new TexError("pgfmath: unexpected end of expression")
		if (p.t === "num") return p.v
		if (p.t === "(") {
			const v = this.ternary()
			// pgfmath closes parentheses left open at the end (the tubes have "(r*sin(a)")
			if (this.peek() === undefined) return v
			if (this.peek()?.t !== ")") throw new TexError("pgfmath: missing )")
			this.i++
			return v
		}
		if (p.t === "id") {
			const name = p.s
			if (name === "pi") return Math.PI
			if (name === "e") return Math.E
			if (name === "true") return 1
			if (name === "false") return 0
			if (this.peek()?.t !== "(") throw new TexError(`pgfmath: unknown name ${name}`)
			this.i++
			const args: V[] = []
			if (this.peek()?.t !== ")") {
				for (;;) {
					args.push(this.ternary())
					if (this.peek()?.t === ",") {
						this.i++
						continue
					}
					break
				}
			}
			// a call left open at the end is closed too (the tubes have "x + r*cos(a")
			if (this.peek() !== undefined) {
				if (this.peek()?.t !== ")") throw new TexError(`pgfmath: missing ) after arguments of ${name}`)
				this.i++
			}
			if (name === "ifthenelse") return op("?:", args[0], args[1], args[2])
			if (name === "veclen") return op("sqrt", op("+", op("*", args[0], args[0]), op("*", args[1], args[1])))
			if (name === "sign") return op("?:", op("<", args[0], 0), -1, op("?:", op(">", args[0], 0), 1, 0))
			if (name === "deg") return op("*", args[0], 180 / Math.PI)
			if (name === "rad") return op("*", args[0], Math.PI / 180)
			// its argument is the height already (see lex)
			if (name === "height") return args[0]
			const f = FUNCS[name]
			if (!f) throw new TexError(`pgfmath: unknown function ${name}`)
			return op(f, ...args)
		}
		throw new TexError(`pgfmath: unexpected ${JSON.stringify(p)}`)
	}
}

export function pgfmathParse(e: Engine, toks: Tok[]): V {
	return parseExpanded(e, e.expandFully(toks))
}

function parseExpanded(e: Engine, expanded: Tok[]): V {
	try {
		return new Parser(lex(e, expanded)).parse()
	} catch (err) {
		if (err instanceof TexError) err.message += ` (in "${toksToString(expanded)}" at ${e.where()})`
		throw err
	}
}

/** The register named by the argument of \pgfmathsetlength and friends. */
function regArg(e: Engine): { kind: "count" | "dimen"; idx: number } {
	const t = e.readArg().find((x) => x.k === "cs")
	const m = t && e.meaningOf(t)
	if (!m || m.t !== "reg" || m.kind === "toks") throw new TexError(`pgfmath: not a register at ${e.where()}`)
	return { kind: m.kind, idx: m.idx }
}

function macroArg(e: Engine): Tok {
	const t = e.readArg().find((x) => x.k === "cs")
	if (!t) throw new TexError("pgfmath: missing macro")
	return t
}

/** \pgfmathresult as pgfmath writes it (numbers like "3.0"). */
function resultToks(v: V): Tok[] {
	return isNum(v) ? valueToks(v, "pt").slice(0, -2) : [{ k: "sym", v }]
}

/**
 * \pgfmathparse's result text. pgfmath's fast lane: an expression that expands to digits and
 * dots only is returned as it is (`0` stays `0`, `1.50` stays `1.50`), not as a parsed number.
 */
function parseText(e: Engine, toks: Tok[]): Tok[] {
	const expanded = e.expandFully(toks)
	if (expanded.length && expanded.every((t) => t.k === "ch" && /^[0-9.]$/.test(t.c)))
		return expanded.map((t) => ({ ...t, cat: CAT.other }) as Tok)
	return resultToks(parseExpanded(e, expanded))
}

export function installPgfmath(e: Engine): void {
	const N = (name: string, fn: () => void) => e.defineNative(name, fn)
	const setResult = (v: V) => e.defMacro("pgfmathresult", resultToks(v))
	N("pgfmathparse", () => e.defMacro("pgfmathresult", parseText(e, e.readArg())))
	N("pgfmathsetlength", () => {
		const r = regArg(e)
		e.setReg(r.kind, r.idx, pgfmathParse(e, e.readArg()))
	})
	N("pgfmathaddtolength", () => {
		const r = regArg(e)
		e.setReg(r.kind, r.idx, op("+", e.getReg(r.kind, r.idx), pgfmathParse(e, e.readArg())))
	})
	N("pgfmathsetcount", () => {
		const r = regArg(e)
		e.setReg(r.kind, r.idx, op("trunc", pgfmathParse(e, e.readArg())))
	})
	N("pgfmathsetmacro", () => {
		const t = macroArg(e)
		const body = parseText(e, e.readArg())
		e.setMeaningTok(t as never, { t: "macro", params: [], body })
		e.defMacro("pgfmathresult", body)
	})
	N("pgfmathsetlengthmacro", () => {
		const t = macroArg(e)
		const v = pgfmathParse(e, e.readArg())
		e.setMeaningTok(t as never, { t: "macro", params: [], body: valueToks(v, "pt") })
	})
	N("pgfmathtruncatemacro", () => {
		const t = macroArg(e)
		const v = op("trunc", pgfmathParse(e, e.readArg()))
		e.setMeaningTok(t as never, { t: "macro", params: [], body: valueToks(v, "") })
	})
	const binary = (name: string, f: (a: V, b: V) => V) =>
		N(name, () => {
			const a = pgfmathParse(e, e.readArg())
			const b = pgfmathParse(e, e.readArg())
			setResult(f(a, b))
		})
	binary("pgfmathadd", (a, b) => op("+", a, b))
	binary("pgfmathsubtract", (a, b) => op("-", a, b))
	binary("pgfmathmultiply", (a, b) => op("*", a, b))
	binary("pgfmathdivide", (a, b) => op("/", a, b))
	binary("pgfmathmod", (a, b) => op("mod", a, b))
	N("pgfmathround", () => setResult(op("round", pgfmathParse(e, e.readArg()))))
	N("pgfmathint", () => setResult(op("trunc", pgfmathParse(e, e.readArg()))))
	N("pgfmathabs", () => setResult(op("abs", pgfmathParse(e, e.readArg()))))
}

export { formatNum }
