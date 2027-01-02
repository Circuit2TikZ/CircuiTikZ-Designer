import { OPEN_KEY } from "../../../../src/scripts/ctikz/optstore.ts"
import { CowMap } from "./cowmap.ts"
import { exprToString, input, isNum, isText, numeric, op, str, variable, type Expr, type Stmt, type V } from "../ir.ts"
import { defaultCatcodes, FileSource } from "./lexer.ts"
import {
	CAT,
	ch,
	cs,
	isBgroup,
	isEgroup,
	isSpace,
	SPACE,
	strToks,
	toksToString,
	type CsTok,
	type MarkTok,
	type Tok,
} from "./tokens.ts"

const KEY_PREFIX = "pgfk@/tikz/circuitikz/"

// A TeX interpreter for the subset of TeX that CircuiTikZ uses. It runs the package definitions
// concretely and the drawing code of shapes symbolically: option values travel as `sym` tokens,
// arithmetic on them builds expressions, and a condition on them forks the execution (see
// `decide` and `explore`). PGF, pgfkeys and pgfmath are implemented natively in ../pgf/.

// ------------------------------------------------------------------------------------------ //
// Meanings and state

export type Meaning =
	| { t: "macro"; params: Tok[]; body: Tok[]; long?: boolean; prot?: boolean }
	| { t: "prim"; name: string }
	| { t: "native"; name: string; expandable?: boolean }
	| { t: "char"; tok: Tok } // \let\x=<character>
	| { t: "reg"; kind: RegKind; idx: number }
	| { t: "chardef"; v: number }

export type RegKind = "count" | "dimen" | "toks"

export interface Box {
	wd: V
	ht: V
	dp: V
}

type SaveEntry =
	| { k: "meaning"; name: string; old: Meaning | undefined }
	| { k: "reg"; kind: RegKind; idx: number; old: V | Tok[] | undefined }
	| { k: "box"; idx: number; old: Box | undefined }
	| { k: "catcode"; c: string; old: number }

interface SaveFrame {
	kind: "simple" | "semi" | "native"
	entries: SaveEntry[]
	/** tokens inserted by \aftergroup */
	after: Tok[]
	/** run when the group ends (native groups) */
	onEnd?: () => void
}

interface CondEntry {
	/** "eval": the condition of this conditional is still being scanned */
	kind: "if" | "case" | "eval"
	/** we are in the \else part (or after the selected \or) */
	inElse: boolean
}

interface ListSource {
	kind: "list"
	toks: Tok[]
	i: number
}
type Source = ListSource | FileSource

export interface State {
	meanings: CowMap<string, Meaning>
	counts: Map<number, V>
	dimens: Map<number, V>
	toks: Map<number, Tok[]>
	boxes: Map<number, Box>
	catcodes: Map<string, number>
	save: SaveFrame[]
	cond: CondEntry[]
	/** registers that are loop variables of a symbolic loop: key "kind:idx" -> variable name */
	loopVars: Map<string, string>
	/** counter for names of generated variables (part of the state so replays reuse names) */
	varCounter: number
	/** choice options whose value this path has fixed (see concretize) */
	known: Map<string, string>
}

export interface Snapshot {
	state: State
	input: { src: Source; i: number }[]
	stmtsLen: number
	/** state of engine extensions (see Engine.extState), with their equality for joins */
	ext: { v: unknown; eq: (a: unknown, b: unknown) => boolean; merge?: (a: unknown, b: unknown) => unknown }[]
}

/** State that an extension (the shape layer's named nodes) keeps outside the TeX state. */
export interface ExtState {
	save(): unknown
	restore(v: unknown): void
	equal(a: unknown, b: unknown): boolean
	/** the joined state of two branches, if they can be joined though not equal */
	merge?(a: unknown, b: unknown): unknown
}

// ------------------------------------------------------------------------------------------ //
// Exploration contexts (see decide/explore)

export class Fork {
	ctx: Ctx
	cond: V
	constructor(ctx: Ctx, cond: V) {
		this.ctx = ctx
		this.cond = cond
	}
}

/** Thrown in a probing context (concrete loop unrolling) when a condition is symbolic. */
export class NeedSymbolic {
	ctx: Ctx
	/** the condition that needs the symbolic loop */
	cond: V
	/** open conditionals when it was decided (deeper than the loop's own: inside the body) */
	depth: number
	constructor(ctx: Ctx, cond: V, depth: number) {
		this.ctx = ctx
		this.cond = cond
		this.depth = depth
	}
}

export type Ctx =
	| {
			kind: "explore"
			prefix: boolean[]
			idx: number
			stmts: Stmt[]
			markerPos: number
			joinDepth: number
			/** conditions on options already decided on this path (see decide) */
			conds: Map<string, boolean>
	  }
	| { kind: "probe"; stmts: Stmt[] }

export class TexError extends Error {
	/** the options that the path to the error decided on, the last decision first (set by explore) */
	pathOptions?: string[]
}

/** A conditional cannot be joined at its \fi (see Engine.tryJoin); fall back to forking. */
/** \errmessage on an explored path while Engine.errorPaths is set: the path ends with a runtime error */
class PathError {
	msg: string
	constructor(msg: string) {
		this.msg = msg
	}
}

/** an unrolled loop's own condition became symbolic: the loop is summarized instead (loops.ts) */
export class UnrollAbort {}

class JoinAbort {
	reason: string
	constructor(reason: string) {
		this.reason = reason
	}
}

/** limit of the replays of one exploration (2^n for n independent conditions) */
const MAX_PATHS = 4096

// ------------------------------------------------------------------------------------------ //

type NativeFn = (e: Engine, self: CsTok) => void
type PrimFn = (e: Engine, self: CsTok, prefix: Prefix) => void
interface Prefix {
	global: boolean
	long: boolean
	prot: boolean
}

const IF_PRIMS = new Set([
	"ctz@ifvalue", // a condition as a symbolic value
	"ctz@ifsym", // a \newif flag that is a boolean option
	"if",
	"ifcat",
	"ifx",
	"ifnum",
	"ifdim",
	"ifodd",
	"ifcase",
	"iftrue",
	"iffalse",
	"ifcsname",
	"ifdefined",
	"ifvoid",
	"ifhbox",
	"ifvbox",
	"ifmmode",
	"ifvmode",
	"ifhmode",
	"ifinner",
	"ifeof",
	"ifincsname",
])

const EXPANDABLE_PRIMS = new Set([
	...IF_PRIMS,
	"else",
	"fi",
	"or",
	"unless",
	"expandafter",
	"noexpand",
	"csname",
	"string",
	"number",
	"romannumeral",
	"the",
	"unexpanded",
	"detokenize",
	"input",
	"endinput",
	"jobname",
	"meaning",
])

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
	em: 10, // cmr10 quad
	ex: 4.30554, // cmr10 x-height
	px: 72.27 / 96,
}

export function formatNum(x: number): string {
	if (!isFinite(x)) throw new TexError(`number out of range: ${x}`)
	const r = Math.round(x * 100000) / 100000
	let s = r.toFixed(5).replace(/0+$/, "")
	if (s.endsWith(".")) s += "0"
	return s === "-0.0" ? "0.0" : s
}

/** Tokens that a value produces with \the (dimensions get "pt"). */
export function valueToks(v: V, unit: "" | "pt"): Tok[] {
	const num: Tok[] = isNum(v) ? strToks(unit ? formatNum(v) : String(Math.trunc(v))) : [{ k: "sym", v }]
	return unit ? [...num, ch("p"), ch("t")] : num
}

function cloneState(s: State): State {
	return {
		meanings: s.meanings.clone(),
		counts: new Map(s.counts),
		dimens: new Map(s.dimens),
		toks: new Map(s.toks),
		boxes: new Map(s.boxes),
		// shared: changes are rare and copy it (Engine.setCatcode)
		catcodes: s.catcodes,
		save: s.save.map((f) => ({ ...f, entries: [...f.entries], after: [...f.after] })),
		cond: s.cond.map((c) => ({ ...c })),
		loopVars: new Map(s.loopVars),
		varCounter: s.varCounter,
		known: new Map(s.known),
	}
}

export class Engine {
	st: State
	input: Source[] = []
	natives = new Map<string, NativeFn>()
	prims = new Map<string, PrimFn>()
	ctxStack: Ctx[] = []
	/** statements go here when no exploration context is active (concrete code emits nothing) */
	private rootStmts: Stmt[] = []
	files: (name: string) => string | undefined
	log: string[] = []
	/** when set, records the keys and \newif flags that are read (for the option survey) */
	reads: Set<string> | undefined
	private afterAssignment: Tok | undefined
	private nextReg = { count: 100, dimen: 100, toks: 100, box: 100 }
	/** set by the edef collector: \the and \unexpanded deliver tokens without further expansion */
	private edefDepth = 0
	/** loop markers for \pgfmathloop and friends */
	loopFlag = false

	constructor(files: (name: string) => string | undefined) {
		this.files = files
		this.st = {
			meanings: new CowMap(),
			counts: new Map(),
			dimens: new Map(),
			toks: new Map(),
			boxes: new Map(),
			catcodes: defaultCatcodes(),
			save: [],
			cond: [],
			loopVars: new Map(),
			varCounter: 0,
			known: new Map(),
		}
		for (const p of EXPANDABLE_PRIMS) this.st.meanings.set(p, { t: "prim", name: p })
		installPrimitives(this)
	}

	// ---------------------------------------------------------------- meanings

	meaning(name: string): Meaning | undefined {
		return this.st.meanings.get(name)
	}

	meaningOf(t: Tok): Meaning | undefined {
		if (t.k !== "cs") return undefined
		return this.st.meanings.get(t.active ? `~${t.name}` : t.name)
	}

	private keyOf(t: CsTok): string {
		return t.active ? `~${t.name}` : t.name
	}

	setMeaning(name: string, m: Meaning | undefined, global = false): void {
		this.assign({ k: "meaning", name, old: this.st.meanings.get(name) }, global, () => {
			if (m === undefined) this.st.meanings.delete(name)
			else this.st.meanings.set(name, m)
		})
	}

	setMeaningTok(t: CsTok, m: Meaning | undefined, global = false): void {
		this.setMeaning(this.keyOf(t), m, global)
	}

	defineNative(name: string, fn: NativeFn, expandable = false): void {
		this.natives.set(name, fn)
		this.st.meanings.set(name, { t: "native", name, expandable })
	}

	definePrim(name: string, fn: PrimFn): void {
		this.prims.set(name, fn)
		this.st.meanings.set(name, { t: "prim", name })
	}

	/** \def without parameters (used by natives). */
	defMacro(name: string, body: Tok[], global = false, params: Tok[] = []): void {
		this.setMeaning(name, { t: "macro", params, body }, global)
	}

	isDefined(name: string): boolean {
		return this.st.meanings.has(name)
	}

	// ---------------------------------------------------------------- groups and assignments

	private assign(entry: SaveEntry, global: boolean, apply: () => void): void {
		if (global) {
			// a global assignment cancels all pending restores of the same item
			for (const f of this.st.save) f.entries = f.entries.filter((e) => !sameItem(e, entry))
		} else {
			const top = this.st.save[this.st.save.length - 1]
			if (top && !top.entries.some((e) => sameItem(e, entry))) top.entries.push(entry)
		}
		apply()
		if (this.afterAssignment) {
			const t = this.afterAssignment
			this.afterAssignment = undefined
			this.backToks([t])
		}
	}

	beginGroup(kind: SaveFrame["kind"], onEnd?: () => void): void {
		this.st.save.push({ kind, entries: [], after: [], onEnd })
	}

	endGroup(kind: SaveFrame["kind"]): void {
		const f = this.st.save.pop()
		if (!f) throw new TexError(`too many group ends (${kind})`)
		if (f.kind !== kind) throw new TexError(`group mismatch: ${f.kind} ended by ${kind}`)
		for (const e of f.entries.reverse()) this.restoreEntry(e)
		f.onEnd?.()
		if (f.after.length) this.backToks(f.after)
	}

	private restoreEntry(e: SaveEntry): void {
		switch (e.k) {
			case "meaning":
				if (e.old === undefined) this.st.meanings.delete(e.name)
				else this.st.meanings.set(e.name, e.old)
				break
			case "reg": {
				const map = this.regMap(e.kind)
				if (e.old === undefined) map.delete(e.idx)
				else map.set(e.idx, e.old as never)
				break
			}
			case "box":
				if (e.old === undefined) this.st.boxes.delete(e.idx)
				else this.st.boxes.set(e.idx, e.old)
				break
			case "catcode":
				this.setCatcode(e.c, e.old)
				break
		}
	}

	regMap(kind: RegKind): Map<number, any> {
		return (
			kind === "count" ? this.st.counts
			: kind === "dimen" ? this.st.dimens
			: this.st.toks
		)
	}

	getReg(kind: "count" | "dimen", idx: number): V {
		return (this.regMap(kind).get(idx) as V) ?? 0
	}

	setReg(kind: RegKind, idx: number, v: V | Tok[], global = false): void {
		const map = this.regMap(kind)
		let val = v
		if (kind !== "toks" && this.st.loopVars.has(`${kind}:${idx}`) && !isNum(v as V)) {
			// inside a symbolic loop body values are immutable `let`s; the loop variable itself is
			// written back at continue/break (see writeBackLoopVars)
			const tmp = this.newVar("t")
			this.emit({ k: "let", name: tmp, v: v as V })
			val = variable(tmp)
		}
		this.assign({ k: "reg", kind, idx, old: map.get(idx) }, global, () => map.set(idx, val))
	}

	/**
	 * Assign the current register and macro values to the loop variables (before continue/break).
	 * A macro's value may read other loop variables (`\the\count*2`): all are read first.
	 */
	writeBackLoopVars(): void {
		const sets: { name: string; v: V }[] = []
		for (const [key, name] of this.st.loopVars) {
			const [kind, rest] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)]
			let v: V
			if (kind === "macro") {
				const m = macroNumber(this.meaning(rest), true)
				if (m === undefined) throw new TexError(`a loop leaves \\${rest} without a number at ${this.where()}`)
				v = m
				if (!isNum(v) && v.k !== "var") {
					const tmp = this.newVar("t")
					this.emit({ k: "let", name: tmp, v, const: true })
					v = variable(tmp)
				}
			} else v = this.getReg(kind as "count" | "dimen", Number(rest))
			if (!(typeof v === "object" && v.k === "var" && v.name === name)) sets.push({ name, v })
		}
		for (const s of sets) this.emit({ k: "set", ...s })
	}

	setBox(idx: number, b: Box, global = false): void {
		this.assign({ k: "box", idx, old: this.st.boxes.get(idx) }, global, () => this.st.boxes.set(idx, b))
	}

	allocReg(kind: "count" | "dimen" | "toks" | "box"): number {
		return this.nextReg[kind]++
	}

	newVar(hint: string): string {
		return `${hint.replace(/[^A-Za-z0-9_]/g, "_")}_${this.st.varCounter++}`
	}

	// ---------------------------------------------------------------- input

	where(): string {
		for (let i = this.input.length - 1; i >= 0; i--) {
			const s = this.input[i]
			if (s.kind === "file") return s.where()
		}
		return "<no file>"
	}

	/** where the current top-level command of the innermost file starts (see FileSource) */
	whereCommand(): string {
		for (let i = this.input.length - 1; i >= 0; i--) {
			const s = this.input[i]
			if (s.kind === "file") return s.whereCommand()
		}
		return "<no file>"
	}

	pushToks(toks: Tok[]): void {
		if (toks.length) this.input.push({ kind: "list", toks, i: 0 })
	}

	backToks(toks: Tok[]): void {
		this.pushToks(toks)
	}

	pushFile(name: string): void {
		const text = this.files(name)
		if (text === undefined) throw new TexError(`file not found: ${name}`)
		this.input.push(new FileSource(name, text, (c) => this.st.catcodes.get(c) ?? CAT.other))
	}

	/** Next raw token, or null at the end of all input. */
	getTok(): Tok | null {
		for (;;) {
			const s = this.input[this.input.length - 1]
			if (!s) return null
			if (s.kind === "list") {
				if (s.i < s.toks.length) return s.toks[s.i++]
				this.input.pop()
				continue
			}
			const t = s.next()
			if (t) return t
			this.input.pop()
		}
	}

	needTok(): Tok {
		const t = this.getTok()
		if (!t) throw new TexError("unexpected end of input")
		return t
	}

	isExpandable(t: Tok): boolean {
		if (t.k !== "cs" || t.noexp) return false
		const m = this.meaningOf(t)
		if (!m) return false
		if (m.t === "macro") return true
		if (m.t === "prim") return EXPANDABLE_PRIMS.has(m.name)
		if (m.t === "native") return !!m.expandable
		return false
	}

	/** Expand the token once (its expansion is pushed onto the input). */
	expandTok(t: CsTok): void {
		const m = this.meaningOf(t)!
		if (m.t === "macro") return this.expandMacro(t, m)
		if (m.t === "native") return this.natives.get(m.name)!(this, t)
		const name = (m as { name: string }).name
		if (IF_PRIMS.has(name)) this.st.cond.push({ kind: "eval", inElse: false })
		this.prims.get(name)!(this, t, { global: false, long: false, prot: false })
	}

	/**
	 * The condition has been scanned: drop the "eval" entry that expandTok pushed. Usually it is on
	 * top; a conditional expanded by the look-ahead after the condition (`\ifdim\x>0pt\iffoo`)
	 * sits above it. Then, like TeX, the entry of this conditional goes below that one (condPos).
	 */
	private endEval(): void {
		const c = this.st.cond
		let i = c.length - 1
		while (i >= 0 && c[i].kind !== "eval") i--
		if (i < 0) throw new TexError("internal: conditional without eval entry")
		c.splice(i, 1)
		this.condPos = i === c.length ? undefined : i
	}
	private condPos: number | undefined

	private pushCond(entry: CondEntry): void {
		if (this.condPos === undefined) this.st.cond.push(entry)
		else this.st.cond.splice(this.condPos, 0, entry)
		this.condPos = undefined
	}

	/**
	 * \else, \or or \fi while a condition is still being scanned (`\ifnum#1=0\else`):
	 * like TeX, insert \relax before it to end the scan, and see the token again afterwards.
	 */
	private earlyCondEnd(name: string): boolean {
		if (this.st.cond[this.st.cond.length - 1]?.kind !== "eval") return false
		this.pushToks([
			{ k: "cs", name: "relax" },
			{ k: "cs", name },
		])
		return true
	}

	/** Next token after expansion (the token is unexpandable). */
	getX(): Tok | null {
		for (;;) {
			const t = this.getTok()
			if (!t) return null
			if (this.isExpandable(t)) {
				const m = this.meaningOf(t)!
				if (this.edefDepth > 0 && m.t === "macro" && m.prot) return t
				this.expandTok(t as CsTok)
				continue
			}
			return t
		}
	}

	needX(): Tok {
		// scanners (numbers, dimensions, \csname, conditions) read with needX, the main loop with getX:
		// a conditional expanded while scanning must not be joined (see tryJoin)
		this.scanDepth++
		try {
			const t = this.getX()
			if (!t) throw new TexError("unexpected end of input")
			return t
		} finally {
			this.scanDepth--
		}
	}
	/** > 0 while a scanner expands (needX) */
	private scanDepth = 0

	// ---------------------------------------------------------------- macros

	private expandMacro(self: CsTok, m: Extract<Meaning, { t: "macro" }>): void {
		const args: Tok[][] = []
		const p = m.params
		let i = 0
		// leading literal tokens must match
		while (i < p.length && p[i].k !== "param") {
			const t = this.needTok()
			if (!sameTok(t, p[i]))
				throw new TexError(`use of \\${self.name} does not match its definition at ${this.where()}`)
			i++
		}
		// `#1#2#3#4\relax`: a macro that splits a value into characters (see readUndelimited)
		const rest = p.slice(i)
		const splits =
			rest.length > 2 &&
			rest.slice(0, -1).every((t) => t.k === "param") &&
			rest[rest.length - 1].k !== "param" &&
			rest[rest.length - 2].k === "param"
		while (i < p.length) {
			const n = (p[i] as { n: number }).n
			i++
			// delimiter = literal tokens up to the next parameter
			const delim: Tok[] = []
			while (i < p.length && p[i].k !== "param") delim.push(p[i++])
			args[n] = delim.length ? this.readDelimited(delim, self) : this.readUndelimited(true, splits)
		}
		if (m.body.length === 0) return
		const out: Tok[] = []
		for (const t of m.body) {
			if (t.k === "param") out.push(...(args[t.n] ?? []))
			else out.push(t)
		}
		this.pushToks(out)
	}

	/** An undelimited argument: one token or a balanced group without its braces. */
	readUndelimited(macroArg = false, splits = false): Tok[] {
		let t = this.needTok()
		while (isSpace(t) || (t.k === "cs" && t.name === "par" && !t.active)) t = this.needTok()
		if (isBgroup(t)) return this.readBalanced()
		// an unbraced option value is several tokens in TeX (`none`, `1111110`): a macro's argument
		// is its first character. A macro that splits a value (`\pgf@circ@trcircle@split#1#2#3#4\relax`)
		// gets char(s, i), the rest stays in the input; elsewhere (list parsing) the value must be
		// known. (Natives read a value whole.)
		if (macroArg && t.k === "sym" && !isNum(t.v) && (t.v.k === "in" || isText(t.v))) {
			if (!splits)
				throw new TexError(`${exprToString(t.v)} must be known at build time (split as a macro argument)`)
			this.backToks([{ k: "sym", v: op("substr", t.v, 1) }])
			return [{ k: "sym", v: op("char", t.v, 0) }]
		}
		return [t]
	}

	/** Reads until the matching } (the { was already read); returns the inner tokens. */
	readBalanced(): Tok[] {
		const out: Tok[] = []
		let depth = 1
		for (;;) {
			const t = this.needTok()
			if (isBgroup(t)) depth++
			else if (isEgroup(t) && --depth === 0) return out
			out.push(t)
		}
	}

	readDelimited(delim: Tok[], self: CsTok): Tok[] {
		const out: Tok[] = []
		let depth = 0
		for (;;) {
			const t = this.getTok()
			if (!t) throw new TexError(`runaway argument of \\${self.name}`)
			// `#{`: the { ends the argument and stays in the input
			if (depth === 0 && isBgroup(t) && isBgroup(delim[delim.length - 1])) {
				const n = delim.length - 1
				let ok = out.length >= n
				for (let j = 0; ok && j < n; j++) ok = sameTok(out[out.length - n + j], delim[j])
				if (ok) {
					this.backToks([t])
					out.length -= n
					return out
				}
			}
			out.push(t)
			if (isBgroup(t)) depth++
			else if (isEgroup(t)) depth--
			if (depth === 0 && out.length >= delim.length) {
				let ok = true
				for (let j = 0; j < delim.length; j++)
					if (!sameTok(out[out.length - delim.length + j], delim[j])) {
						ok = false
						break
					}
				if (ok) {
					out.length -= delim.length
					// strip one pair of braces around the whole argument
					if (out.length >= 2 && isBgroup(out[0]) && isEgroup(out[out.length - 1])) {
						let d = 0,
							whole = true
						for (let j = 0; j < out.length; j++) {
							if (isBgroup(out[j])) d++
							else if (isEgroup(out[j])) d--
							if (d === 0 && j < out.length - 1) {
								whole = false
								break
							}
						}
						if (whole) return out.slice(1, -1)
					}
					return out
				}
			}
		}
	}

	/** Parse a \def: parameter text up to {, then the balanced body. */
	readDefinition(): { params: Tok[]; body: Tok[] } {
		const params: Tok[] = []
		for (;;) {
			const t = this.needTok()
			if (isBgroup(t)) break
			if (t.k === "ch" && t.cat === CAT.param) {
				const d = this.needTok()
				if (isBgroup(d)) {
					// #{ : the { is also a delimiter
					params.push(d)
					this.backToks([d])
					continue
				}
				params.push({ k: "param", n: Number((d as { c: string }).c) })
			} else params.push(t)
		}
		return { params, body: paramsInBody(this.readBalanced()) }
	}

	// ---------------------------------------------------------------- full expansion (\edef)

	/** Expand tokens completely, as \edef does. */
	expandFully(toks: Tok[]): Tok[] {
		const end: MarkTok = { k: "mark", run: () => {}, label: "edef-end" }
		this.pushToks([...toks, end])
		const out: Tok[] = []
		this.edefDepth++
		try {
			for (;;) {
				const t = this.needTok()
				if (t === end) return out
				if (t.k === "cs" && t.noexp) {
					out.push({ ...t, noexp: undefined })
					continue
				}
				if (this.isExpandable(t)) {
					const m = this.meaningOf(t)!
					if (m.t === "macro" && m.prot) {
						out.push(t)
						continue
					}
					if (m.t === "prim" && (m.name === "the" || m.name === "unexpanded")) {
						out.push(...(m.name === "the" ? this.theToks() : this.readGeneralText()))
						continue
					}
					this.expandTok(t as CsTok)
					continue
				}
				out.push(t)
			}
		} finally {
			this.edefDepth--
		}
	}

	/** {…} after \unexpanded, \detokenize and friends (expanding to find the {). */
	readGeneralText(): Tok[] {
		const t = this.needX()
		if (!isBgroup(t)) throw new TexError("missing { in general text")
		return this.readBalanced()
	}

	// ---------------------------------------------------------------- conditionals

	/** Skip to the matching \else, \or or \fi of the current conditional (raw tokens). */
	private skipCond(): "else" | "or" | "fi" {
		let depth = 0
		for (;;) {
			const t = this.needTok()
			if (t.k !== "cs") continue
			const m = this.meaningOf(t)
			if (!m || m.t !== "prim") continue
			if (IF_PRIMS.has(m.name)) depth++
			else if (m.name === "fi") {
				if (depth === 0) return "fi"
				depth--
			} else if (depth === 0 && (m.name === "else" || m.name === "or")) return m.name
		}
	}

	/** Start a conditional with the given outcome. */
	conditional(b: boolean): void {
		if (b) {
			this.pushCond({ kind: "if", inElse: false })
			return
		}
		// conditionals opened while the condition was scanned: like TeX (tex.web §500), each \\fi
		// found while skipping closes one of them, and \\else is ignored until they are closed
		if (this.condPos !== undefined) {
			let open = this.st.cond.length - this.condPos
			this.condPos = undefined
			while (open > 0) {
				if (this.skipCond() === "fi") {
					this.st.cond.pop()
					open--
				}
			}
		}
		const r = this.skipCond()
		if (r === "else") this.st.cond.push({ kind: "if", inElse: true })
		else if (r === "or") throw new TexError("\\or in a conditional that is not \\ifcase")
	}

	ifcase(n: number): void {
		this.endEval()
		// skipping cases with a conditional open above this one is not supported (case 0 needs none)
		if (this.condPos !== undefined && n !== 0)
			throw new TexError(`\\ifcase below an open conditional is not supported at ${this.where()}`)
		let k = n
		while (k > 0) {
			const r = this.skipCond()
			if (r === "fi") return
			if (r === "else") {
				this.st.cond.push({ kind: "case", inElse: true })
				return
			}
			k--
		}
		this.pushCond({ kind: "case", inElse: false })
	}

	/**
	 * \ifcase on a symbolic value: rewritten to `\ifnum n=0 A\else\ifnum n=1 B\else … D\fi\fi`, so that
	 * the cases join like other conditionals (case-by-case forks would multiply the paths after
	 * it). The cases are split on raw tokens, as TeX skips them.
	 */
	ifcaseSymbolic(n: V): void {
		this.endEval()
		if (this.condPos !== undefined)
			throw new TexError(`symbolic \ifcase below an open conditional at ${this.where()}`)
		const cases: Tok[][] = [[]]
		let other: Tok[] | undefined
		let depth = 0
		for (;;) {
			const t = this.needTok()
			const m = t.k === "cs" ? this.meaningOf(t) : undefined
			const prim = m?.t === "prim" ? m.name : ""
			if (IF_PRIMS.has(prim)) depth++
			else if (prim === "fi" && depth-- === 0) break
			else if (depth === 0 && prim === "or" && !other) {
				cases.push([])
				continue
			} else if (depth === 0 && prim === "else") {
				other = []
				continue
			}
			;(other ?? cases[cases.length - 1]).push(t)
		}
		const out: Tok[] = []
		cases.forEach((body, i) => {
			out.push(
				cs("ifnum"),
				{ k: "sym", v: n },
				ch("=", CAT.other),
				...strToks(String(i)),
				SPACE,
				...body,
				cs("else")
			)
		})
		out.push(...(other ?? []), ...cases.map(() => cs("fi")))
		this.pushToks(out)
	}

	condElse(name: "else" | "or"): void {
		if (this.earlyCondEnd(name)) return
		const top = this.st.cond[this.st.cond.length - 1]
		if (!top) throw new TexError(`extra \\${name} at ${this.where()}`)
		// end of the executed branch: skip the rest
		for (;;) {
			const r = this.skipCond()
			if (r === "fi") break
		}
		this.st.cond.pop()
	}

	condFi(): void {
		if (this.earlyCondEnd("fi")) return
		if (!this.st.cond.pop()) throw new TexError(`extra \\fi at ${this.where()}`)
	}

	/** Truth of a condition; symbolic conditions fork the current exploration. */
	decide(c: V): boolean {
		const value = this.decideNew(c)
		const v = value && comparedToZero(c, ">")
		if (v) this.positive.add(v)
		return value
	}
	private decideNew(c: V): boolean {
		if (isNum(c)) return c !== 0
		const ctx = this.ctxStack[this.ctxStack.length - 1]
		if (!ctx) throw new TexError(`symbolic condition ${exprToString(c)} outside of symbolic execution`)
		if (ctx.kind === "probe") throw new NeedSymbolic(ctx, c, this.st.cond.length)
		this.checkUnroll()
		// a condition on options only has the same value wherever it comes up again on this path
		// (each anchor runs the saved anchors again); conditions on variables may change (loops)
		const key = condKey(c)
		const known = key ? ctx.conds.get(key) : undefined
		if (known !== undefined) return known
		if (ctx.joinDepth > 0) throw new JoinAbort(`decision on ${exprToString(c).slice(0, 60)}`)
		if (ctx.idx < ctx.prefix.length) {
			const d = ctx.prefix[ctx.idx++]
			if (ctx.idx === ctx.prefix.length) ctx.markerPos = ctx.stmts.length
			if (key) ctx.conds.set(key, d)
			return d
		}
		throw new Fork(ctx, c)
	}

	/** The value of a condition if this path has decided it already. */
	knownCond(c: V): boolean | undefined {
		const ctx = this.ctxStack[this.ctxStack.length - 1]
		const key = condKey(c)
		return ctx?.kind === "explore" && key ? ctx.conds.get(key) : undefined
	}

	// ---------------------------------------------------------------- conditionals with values

	/** Variables that this iteration of a loop has found to be > 0 (see summarize), e.g. the number of a pin */
	positive = new Set<string>()

	/** set by \\unless for the next conditional */
	unlessNext = false

	/**
	 * Open conditionals of the loops being unrolled (loops.ts): a symbolic condition at that depth
	 * or above is the loop's own test, so the loop must be summarized.
	 */
	unrollDepths: number[] = []
	private checkUnroll(): void {
		const d = this.unrollDepths[this.unrollDepths.length - 1]
		if (d !== undefined && this.st.cond.length <= d) throw new UnrollAbort()
	}

	conditionalV(c: V): void {
		this.endEval()
		const neg = this.unlessNext
		this.unlessNext = false
		// what is known to be > 0 isn't 0
		const v = comparedToZero(c, "==")
		if (v && this.positive.has(v)) c = 0
		if (!isNum(c) && c.k === "op" && c.op === "==" && c.a[1] === 0 && this.knownCond(op(">", c.a[0], 0))) c = 0
		if (!isNum(c) && this.knownCond(c) === undefined && this.condPos === undefined) {
			this.checkUnroll()
			if (this.scanDepth > 0 ? this.tryValueJoin(c, neg) : this.tryJoin(c, neg)) return
		}
		this.conditional(this.decide(c) !== neg)
	}

	/**
	 * A conditional that a scanner expands (`\ifnum\ifA 1\else\ifB 1\else 0 \fi\fi =1`): if both
	 * branches expand to just a number, the scanner gets one symbolic value `c ? n1 : n2` instead
	 * of forking the rest of the shape. Anything else (a decision, statements, other tokens) forks.
	 */
	private tryValueJoin(c: V, neg: boolean): boolean {
		const ctx = this.ctxStack[this.ctxStack.length - 1]
		if (!ctx || ctx.kind !== "explore") return false
		const depth = this.st.cond.length
		const s0 = this.snapshot()
		const n0 = ctx.stmts.length
		const run = (b: boolean): { v: V; snap: Snapshot } | undefined => {
			this.restore(s0)
			ctx.joinDepth++
			try {
				this.conditional(b)
				const toks: Tok[] = []
				// one expansion at a time (see tryJoin)
				while (this.st.cond.length > depth) {
					const t = this.getTok()
					if (!t || toks.length > 24) return undefined
					if (this.isExpandable(t)) this.expandTok(t as CsTok)
					else toks.push(t)
				}
				if (ctx.stmts.length !== n0) return undefined
				const v = numberOf(toks)
				return v === undefined ? undefined : { v, snap: this.snapshot() }
			} catch (err) {
				if (err instanceof JoinAbort) return undefined
				throw err
			} finally {
				ctx.joinDepth--
			}
		}
		const yes = run(true)
		const no = yes && run(false)
		const d = yes && no && joinDiff(yes.snap, no.snap)
		// expansion assigns nothing: the states must agree completely
		if (!d || typeof d === "string" || d.regs.length || d.macros.length) {
			this.restore(s0)
			return false
		}
		// the TeX branch `true` runs when c !== neg
		const v = neg ? op("?:", c, no.v, yes.v) : op("?:", c, yes.v, no.v)
		this.backToks([{ k: "sym", v }])
		return true
	}

	/** when set, counts why joins failed (diagnostics) */
	joinAborts: Map<string, number> | undefined
	/** end marks of the active execToks frames */
	ownMarks = new Set<MarkTok>()
	/** > 0 while a join attempt runs a catch-up step after the \fi */
	private catchUp = 0
	/** per active join attempt: the frames that were active when it started */
	private joinGuards: Set<MarkTok>[] = []

	/**
	 * Join a symbolic conditional at its \fi: run both branches up to the \fi; if they leave the
	 * same TeX state, emit `if (c) {…} else {…}` and continue once. Without this every following
	 * statement would be executed (and generated) twice per condition. Returns false when the
	 * branches differ or cannot be run locally; the caller then forks.
	 */
	private tryJoin(c: V, neg: boolean): boolean {
		const ctx = this.ctxStack[this.ctxStack.length - 1]
		if (!ctx || ctx.kind !== "explore") return false
		// a new condition in a catch-up step ends that attempt anyway (decide aborts it); a nested
		// join there would only repeat the work, exponentially for a row of conditionals
		if (this.catchUp > 0) return false
		// in full expansion (\edef, \csname, key names) a branch's tokens are output, not state:
		// a join would compare only the state and drop them (`\ifpgf@circuit@fulldiode full\else …`)
		if (this.edefDepth > 0) return false
		// likewise while a scanner reads a number (`\ifnum\ifpgf@x 1\else 0 \fi =1`): a branch would
		// execute the digits instead of handing them to the scanner
		if (this.scanDepth > 0) return false
		const depth = this.st.cond.length
		const s0 = this.snapshot()
		const outer = ctx.stmts
		interface Branch {
			/** the value of c in this branch */
			value: boolean
			stmts: Stmt[]
			/** states after the \fi and after each further step, with the statement count */
			states: { snap: Snapshot; n: number; after: Tok | undefined }[]
			done: boolean
		}
		// run code of a branch with its own statement list; decisions and foreign marks abort
		// variables created in the branches get distinct names: a register that holds `j_3` in both
		// branches would otherwise look equal though each branch's j_3 is a different value
		let high = s0.state.varCounter
		// in a branch the condition is known (its \fi may be followed by the same test again)
		const key = condKey(c)
		const within = (br: Branch, from: Snapshot, fn: () => void) => {
			this.restore(from)
			this.st.varCounter = Math.max(this.st.varCounter, high)
			const conds = ctx.conds
			ctx.conds = new Map(conds)
			if (key) ctx.conds.set(key, br.value)
			const { positive } = this
			const v = br.value && comparedToZero(c, ">")
			if (v) this.positive = new Set([...positive, v])
			ctx.stmts = br.stmts
			ctx.joinDepth++
			this.joinGuards.push(new Set(this.ownMarks))
			try {
				fn()
			} finally {
				this.joinGuards.pop()
				ctx.joinDepth--
				ctx.stmts = outer
				ctx.conds = conds
				this.positive = positive
				high = Math.max(high, this.st.varCounter)
			}
			br.states.push({ snap: this.snapshot(), n: br.stmts.length, after: this.afterAssignment })
		}
		const branch = (b: boolean): Branch => {
			const br: Branch = { value: b !== neg, stmts: [], states: [], done: false }
			within(br, s0, () => {
				this.conditional(b)
				// one expansion at a time: getX would expand on past the \fi (into a following
				// `\ifnum\@@or>0`, which this branch would then run as its own)
				while (this.st.cond.length > depth) {
					const t = this.getTok()
					if (!t) throw new JoinAbort("input ended")
					if (this.isExpandable(t)) this.expandTok(t as CsTok)
					else this.execute(t)
				}
			})
			return br
		}
		// one more execution step (a branch may be behind the other by an expansion)
		const step = (br: Branch) => {
			if (br.done) return
			try {
				within(br, br.states[br.states.length - 1].snap, () => {
					this.catchUp++
					try {
						const t = this.getX()
						if (!t) throw new JoinAbort("input ended")
						this.execute(t)
					} finally {
						this.catchUp--
					}
				})
			} catch (err) {
				if (!(err instanceof JoinAbort)) throw err
				br.done = true
			}
		}
		try {
			const t = branch(true)
			const f = branch(false)
			let found: (Exclude<ReturnType<typeof joinDiff>, string> & { i: number; j: number }) | undefined
			let reason = ""
			for (let n = 0; n <= JOIN_STEPS && !found; n++) {
				if (n > 0) {
					step(t)
					step(f)
				}
				// the first pair of states that agree (registers may differ: they become variables)
				for (let i = 0; i < t.states.length && !found; i++)
					for (let j = 0; j < f.states.length && !found; j++) {
						if (i < n && j < n) continue
						const a = t.states[i],
							b = f.states[j]
						if (a.after !== b.after) continue
						const d = joinDiff(a.snap, b.snap)
						if (typeof d === "string") reason ||= d
						else found = { i, j, ...d }
					}
			}
			if (!found) throw new JoinAbort(`state differs: ${reason}`)
			const ts = t.states[found.i],
				fs = f.states[found.j]
			const yes = t.stmts.slice(0, ts.n),
				no = f.stmts.slice(0, fs.n)
			this.restore(ts.snap)
			this.extState.forEach((x, i) => x.restore(found!.ext[i]))
			this.st.save = found.save
			this.st.varCounter = high
			const [a, b] = neg ? [no, yes] : [yes, no]
			// macros that hold a number in both branches (`\edef\@@or{1}` in one): `c ? x : y`
			for (const m of found.macros) {
				const v = neg ? op("?:", c, m.no, m.yes) : op("?:", c, m.yes, m.no)
				this.st.meanings.set(m.name, { ...m.meaning, body: [{ k: "sym", v }] })
			}
			for (const name of found.scratch) this.st.meanings.delete(name)
			const val = (snap: Snapshot, r: RegKey) =>
				(snap.state[r.kind === "count" ? "counts" : "dimens"].get(r.idx) ?? 0) as V
			// branches that only change registers: each register becomes `c ? x : y` (max/min for the
			// usual \ifdim comparisons), no statement. Large values (chained joins) go in a variable.
			if (!a.length && !b.length) {
				for (const r of found.regs) {
					const [x, y] = neg ? [val(fs.snap, r), val(ts.snap, r)] : [val(ts.snap, r), val(fs.snap, r)]
					let v = op("?:", c, x, y)
					if (JSON.stringify(v).length > 400) {
						const name = this.newVar("j")
						this.emit({ k: "let", name, v, const: true })
						v = variable(name)
					}
					;(this.regMap(r.kind) as Map<number, V>).set(r.idx, v)
				}
				return true
			}
			// registers with different values: a variable set in both branches (a φ node)
			for (const r of found.regs) {
				const name = this.newVar("j")
				const map = this.regMap(r.kind) as Map<number, V>
				this.emit({ k: "let", name, v: 0 })
				yes.push({
					k: "set",
					name,
					v: (ts.snap.state[r.kind === "count" ? "counts" : "dimens"].get(r.idx) ?? 0) as V,
				})
				no.push({
					k: "set",
					name,
					v: (fs.snap.state[r.kind === "count" ? "counts" : "dimens"].get(r.idx) ?? 0) as V,
				})
				map.set(r.idx, variable(name))
			}
			if (a.length || b.length) this.emit({ k: "if", c, t: a, f: b })
			return true
		} catch (err) {
			if (!(err instanceof JoinAbort)) throw err
			{
				// JOINS=1 diagnostics: the reason and the condition
				const r = `${err.reason} @ ${exprToString(c).slice(0, 90)}`
				this.joinAborts?.set(r, (this.joinAborts.get(r) ?? 0) + 1)
			}
			this.restore(s0)
			if (ctx.joinDepth > 0) throw err
			return false
		}
	}

	/** \newif flags that are boolean options: flag name (\iffoo) -> parameter name */
	flagParams = new Map<string, string>()
	/** possible values of choice options (for concretize) */
	domains = new Map<string, string[]>()

	/**
	 * The text of a value that must be known at build time (a name in \csname, a shape name). A
	 * choice option forks over its domain: `p[k] == v1`, else `p[k] == v2`, …, else the last value.
	 */
	concretize(v: V): string {
		if (isNum(v)) return formatNum(v)
		if (v.k === "str") return v.v
		const dom = v.k === "in" ? this.domains.get(v.name) : undefined
		if (!dom) {
			// the options behind it, so that the transpiler can fix them (see transpile)
			// a loop variable: the options of the conditions that made the loop symbolic
			const names = v.k === "in" ? [] : [...this.inputsOf(v), ...this.loopDeps.flat()]
			const deps = [...new Set(names)].map((n) => exprToString(input(n)))
			throw new TexError(
				`${exprToString(v)} must be known at build time${deps.length ? ` (depends on ${deps.join(", ")})` : ""} at ${this.where()}`
			)
		}
		const name = (v as { name: string }).name
		const known = this.st.known.get(name)
		if (known !== undefined) return known
		let val = dom[dom.length - 1]
		for (let i = 0; i < dom.length - 1; i++)
			if (this.decide(op("==", v, str(dom[i])))) {
				val = dom[i]
				break
			}
		this.st.known.set(name, val)
		return val
	}

	/** The text up to \endcsname, symbolic values kept as such. */
	csnameParts(): (string | V)[] {
		const parts: (string | V)[] = []
		for (;;) {
			const t = this.needX()
			if (t.k === "cs" && t.name === "endcsname") return parts
			if (t.k === "ch") {
				if (typeof parts[parts.length - 1] === "string") parts[parts.length - 1] += t.c
				else parts.push(t.c)
			} else if (t.k === "sym") parts.push(t.v)
			else throw new TexError(`${toksToString([t])} inside \\csname at ${this.where()}`)
		}
	}

	/** The name of an option without a default (see OPEN_KEY), and the number at its end if that is symbolic */
	openKey(parts: (string | V)[]): V[] | undefined {
		const [name, n, ...rest] = parts
		if (typeof name !== "string" || typeof n === "string" || rest.length) return undefined
		const key = name.startsWith(KEY_PREFIX) ? name.slice(KEY_PREFIX.length) : ""
		return OPEN_KEY.test(key) ? [str(key), ...(n === undefined ? [] : [n])] : undefined
	}

	/**
	 * \ifcsname: a name with a symbolic part (`…/label/L\the\count` in a loop over an option) is
	 * undefined for every value if no defined name fits its known parts; else it must be known.
	 */
	ifcsname(): V {
		const parts = this.csnameParts()
		const label = this.openKey(parts)
		if (label) return op("haskey", ...label)
		if (parts.some((x) => typeof x !== "string")) {
			const re = new RegExp(
				`^${parts.map((x) => (typeof x === "string" ? x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : ".*")).join("")}$`
			)
			if (!this.st.meanings.someKey(re)) return 0
		}
		const name = parts.map((x) => (typeof x === "string" ? x : this.concretize(x))).join("")
		return this.isDefined(name) ? 1 : 0
	}

	readDefinitionWith(expand: boolean): { params: Tok[]; body: Tok[] } {
		if (!expand) return this.readDefinition()
		const params: Tok[] = []
		for (;;) {
			const t = this.needTok()
			if (isBgroup(t)) break
			if (t.k === "ch" && t.cat === CAT.param) {
				const d = this.needTok()
				params.push({ k: "param", n: Number((d as { c: string }).c) })
			} else params.push(t)
		}
		const raw = this.readBalanced()
		return { params, body: paramsInBody(this.expandFully(raw)) }
	}

	// ---------------------------------------------------------------- statements and exploration

	emit(s: Stmt): void {
		const ctx = this.ctxStack[this.ctxStack.length - 1]
		;(ctx ? ctx.stmts : this.rootStmts).push(s)
		if (s.k === "let" || s.k === "set") this.varDefs.set(s.name, [...(this.varDefs.get(s.name) ?? []), s.v])
	}

	/** per running symbolic loop: the options its condition depends on */
	loopDeps: string[][] = []
	/** values assigned to each generated variable (to find the options a variable depends on) */
	private varDefs = new Map<string, V[]>()

	/** The options a value depends on, through the variables it reads. */
	inputsOf(v: V, out = new Set<string>(), seen = new Set<string>()): Set<string> {
		if (isNum(v)) return out
		if (v.k === "in") out.add(v.name)
		else if (v.k === "var" && !seen.has(v.name)) {
			seen.add(v.name)
			for (const d of this.varDefs.get(v.name) ?? []) this.inputsOf(d, out, seen)
		} else if (v.k === "op") for (const a of v.a) this.inputsOf(a, out, seen)
		return out
	}

	get stmts(): Stmt[] {
		const ctx = this.ctxStack[this.ctxStack.length - 1]
		return ctx ? ctx.stmts : this.rootStmts
	}

	/** extension state that snapshots save and joins compare (see ExtState) */
	extState: ExtState[] = []

	snapshot(): Snapshot {
		return {
			state: cloneState(this.st),
			input: this.input.map((src) => ({ src, i: src.kind === "list" ? src.i : 0 })),
			stmtsLen: this.stmts.length,
			ext: this.extState.map((x) => ({
				v: x.save(),
				eq: (a, b) => x.equal(a, b),
				merge: x.merge && ((a, b) => x.merge!(a, b)),
			})),
		}
	}

	restore(s: Snapshot): void {
		this.st = cloneState(s.state)
		this.extState.forEach((x, i) => x.restore(s.ext[i].v))
		this.input = s.input.map(({ src, i }) => {
			if (src.kind === "list") src.i = i
			return src
		})
		this.stmts.length = Math.min(this.stmts.length, s.stmtsLen)
	}

	/**
	 * Run `body` for every combination of outcomes of its symbolic conditions and return the
	 * statements as a decision tree. Each run starts from the same snapshot, so no state needs to
	 * be cloned at a fork: the run is simply repeated with the next decision fixed.
	 */
	/**
	 * When set, a TeX error on an explored path ends that path with `rt.fail(message)` instead of
	 * failing the shape: for a numbered anchor, `in 5` of a gate with 2 inputs is an error in TeX too.
	 */
	errorPaths = false

	/**
	 * An error TeX gives for its input (`missing number`, `missing =`, `illegal unit`). With
	 * errorPaths, on a path that decided on options, that combination of options fails in TeX too
	 * (muxdemux with `straight numbers=false` reaches `\ifnum0.0=2`): the path ends with
	 * `rt.fail`. A path that decided nothing has the error at the defaults: an engine gap or a
	 * broken shape, so it stays an error.
	 */
	/** Change a catcode; the map is shared between copies of the state (cloneState), so copy it. */
	setCatcode(c: string, v: number): void {
		this.st.catcodes = new Map(this.st.catcodes).set(c, v)
	}

	inputError(msg: string): never {
		const ctx = this.ctxStack[this.ctxStack.length - 1]
		if (this.errorPaths && ctx?.kind === "explore" && ctx.conds.size) {
			if (ctx.joinDepth > 0) throw new JoinAbort("error")
			throw new PathError(`TeX error for these options: ${msg.replace(/ at .*$/, "")}`)
		}
		throw new TexError(msg)
	}

	explore(body: () => void, onLeaf?: () => void, maxPaths = MAX_PATHS): Stmt[] {
		const snap = this.snapshot()
		let paths = 0
		const go = (prefix: boolean[]): Stmt[] => {
			if (++paths > maxPaths) throw new TexError(`more than ${maxPaths} execution paths`)
			this.restore(snap)
			const ctx: Ctx = {
				kind: "explore",
				prefix,
				idx: 0,
				stmts: [],
				markerPos: prefix.length ? -1 : 0,
				joinDepth: 0,
				conds: new Map(),
			}
			this.ctxStack.push(ctx)
			let fork: V | undefined
			try {
				body()
				onLeaf?.()
			} catch (e) {
				if (e instanceof PathError && this.ctxStack[this.ctxStack.length - 1] === ctx) {
					ctx.stmts.push({ k: "call", fn: "fail", args: [e.msg] })
					this.ctxStack.pop()
					return ctx.stmts.slice(ctx.markerPos)
				}
				if (!(e instanceof Fork) || e.ctx !== ctx) {
					this.ctxStack.pop()
					if (e instanceof TexError && !e.pathOptions) e.pathOptions = pathOptions(ctx.conds)
					throw e
				}
				fork = e.cond
			}
			this.ctxStack.pop()
			const after = ctx.stmts.slice(ctx.markerPos)
			if (fork === undefined) return after
			return [...after, { k: "if", c: fork, t: go([...prefix, true]), f: go([...prefix, false]) }]
		}
		return go([])
	}

	// ---------------------------------------------------------------- main loop

	/** Execute the tokens completely (re-entrant). */
	execToks(toks: Tok[]): void {
		let done = false
		const end: MarkTok = { k: "mark", run: () => (done = true), label: "exec-end" }
		this.pushToks([...toks, end])
		this.ownMarks.add(end)
		try {
			while (!done) {
				const t = this.getX()
				if (!t) throw new TexError("input ended inside execToks")
				this.execute(t)
			}
		} finally {
			this.ownMarks.delete(end)
		}
	}

	/** Run the input until it is exhausted (file loading). */
	runAll(): void {
		for (;;) {
			const t = this.getX()
			if (!t) return
			this.execute(t)
		}
	}

	execute(t: Tok, prefix: Prefix = { global: false, long: false, prot: false }): void {
		switch (t.k) {
			case "mark": {
				// in a join attempt only marks of frames opened inside it may run: other marks have
				// effects outside the TeX state that the attempt could not undo
				const guard = this.joinGuards[this.joinGuards.length - 1]
				if (guard && (!this.ownMarks.has(t) || guard.has(t))) throw new JoinAbort(`mark ${t.label}`)
				t.run()
				return
			}
			case "sym":
				throw new TexError(`stray symbolic value ${exprToString(t.v)} at ${this.where()}`)
			case "param":
				throw new TexError(`stray macro parameter #${t.n}`)
			case "ch":
				switch (t.cat) {
					case CAT.space:
						return
					case CAT.bgroup:
						return this.beginGroup("simple")
					case CAT.egroup:
						return this.endGroup("simple")
					case CAT.math:
					case CAT.align:
					case CAT.sup:
					case CAT.sub:
					case CAT.letter:
					case CAT.other:
						this.typeset(t)
						return
				}
				throw new TexError(`unexpected character ${t.c} (catcode ${t.cat})`)
		}
		if (t.noexp) return // \noexpand'ed token acts like \relax
		const m = this.meaningOf(t)
		if (!m) throw new TexError(`undefined control sequence \\${t.name} at ${this.where()}`)
		switch (m.t) {
			case "prim": {
				const fn = this.prims.get(m.name)
				if (!fn) throw new TexError(`unimplemented primitive \\${m.name} at ${this.where()}`)
				return fn(this, t, prefix)
			}
			case "native":
				return this.natives.get(m.name)!(this, t)
			case "char":
				return this.execute(m.tok, prefix)
			case "reg":
				return this.assignRegister(m.kind, m.idx, prefix.global)
			case "chardef":
				this.typeset(t)
				return
			case "macro":
				throw new TexError("macro reached execute") // expanded by getX
		}
	}

	/** Characters outside of boxes. pgf ignores them in pictures; we record them. */
	typeset(t: Tok): void {
		const s = t.k === "ch" ? t.c : toksToString([t])
		this.log.push(`typeset ${JSON.stringify(s)} at ${this.where()}`)
	}

	// ---------------------------------------------------------------- scanning

	skipSpaces(): Tok {
		let t = this.needX()
		while (isSpace(t)) t = this.needX()
		return t
	}

	scanOptionalEquals(): void {
		const t = this.skipSpaces()
		if (!(t.k === "ch" && t.c === "=" && t.cat === CAT.other)) this.backToks([t])
	}

	/** Matches a keyword (case-insensitive), skipping leading spaces; backs up on failure. */
	scanKeyword(word: string): boolean {
		const seen: Tok[] = []
		let t = this.needX()
		while (isSpace(t) && seen.length === 0) t = this.needX()
		for (let i = 0; ; i++) {
			if (t.k === "ch" && (t.cat === CAT.letter || t.cat === CAT.other) && t.c.toLowerCase() === word[i]) {
				// what follows the keyword stays unexpanded, see skipOneSpace
				if (i === word.length - 1) return true
				seen.push(t)
				t = this.needX()
				continue
			}
			this.backToks([...seen, t])
			return false
		}
	}

	private scanSigns(): { sign: 1 | -1; t: Tok } {
		let sign: 1 | -1 = 1
		for (;;) {
			const t = this.needX()
			if (isSpace(t)) continue
			if (t.k === "ch" && t.cat === CAT.other && (t.c === "+" || t.c === "-")) {
				if (t.c === "-") sign = sign === 1 ? -1 : 1
				continue
			}
			return { sign, t }
		}
	}

	/** An internal integer or dimen at token t, if t is one. */
	private internalValue(t: Tok): { v: V; kind: "int" | "dimen" | "toks" } | undefined {
		if (t.k === "sym") return { v: numeric(t.v), kind: "int" }
		const m = this.meaningOf(t)
		if (!m) return undefined
		if (m.t === "reg") {
			if (m.kind === "toks") return { v: 0, kind: "toks" }
			return { v: this.getReg(m.kind, m.idx), kind: m.kind === "count" ? "int" : "dimen" }
		}
		if (m.t === "chardef") return { v: m.v, kind: "int" }
		if (m.t === "prim") {
			switch (m.name) {
				case "count":
					return { v: this.getReg("count", this.scanIntConcrete()), kind: "int" }
				case "dimen":
					return { v: this.getReg("dimen", this.scanIntConcrete()), kind: "dimen" }
				case "numexpr":
					return { v: this.scanExpr("int"), kind: "int" }
				case "dimexpr":
					return { v: this.scanExpr("dimen"), kind: "dimen" }
				case "catcode": {
					const c = this.scanIntConcrete()
					return { v: this.st.catcodes.get(String.fromCharCode(c)) ?? CAT.other, kind: "int" }
				}
				case "wd":
				case "ht":
				case "dp": {
					const b = this.st.boxes.get(this.scanIntConcrete())
					return { v: b ? b[m.name] : 0, kind: "dimen" }
				}
				case "lastpenalty":
				case "inputlineno":
					return { v: 0, kind: "int" }
			}
		}
		return undefined
	}

	scanInt(): V {
		const { sign, t } = this.scanSigns()
		const iv = this.internalValue(t)
		if (iv) {
			if (iv.kind === "dimen") return mulSign(sign, isNum(iv.v) ? Math.round(iv.v * 65536) : op("*", iv.v, 65536))
			return mulSign(sign, iv.v)
		}
		if (t.k === "ch" && t.c === "`") {
			const c = this.needTok()
			this.skipOneSpace()
			return sign * (c.k === "ch" ? c.c.charCodeAt(0) : (c as CsTok).name.charCodeAt(0))
		}
		if (t.k === "ch" && (t.c === "'" || t.c === '"')) {
			const radix = t.c === "'" ? 8 : 16
			const digits = this.scanDigits(radix === 8 ? /[0-7]/ : /[0-9A-F]/)
			return sign * parseInt(digits, radix)
		}
		this.backToks([t])
		const digits = this.scanDigits(/[0-9]/)
		if (!digits) this.inputError(`missing number at ${this.where()} (got ${toksToString([t])})`)
		return sign * parseInt(digits, 10)
	}

	scanIntConcrete(): number {
		const v = this.scanInt()
		if (!isNum(v)) throw new TexError(`a symbolic value is used where a fixed number is needed at ${this.where()}`)
		return v
	}

	private scanDigits(re: RegExp): string {
		let s = ""
		for (;;) {
			const t = this.needX()
			if (t.k === "ch" && t.cat === CAT.other && re.test(t.c)) {
				s += t.c
				continue
			}
			if (!isSpace(t)) this.backToks([t])
			return s
		}
	}

	private skipOneSpace(): void {
		// `0pt\ifpgfcirc@draw@input@leads`: a boolean option is no space. Expanded here, inside the number, its branches
		// could not be joined.
		const next = this.needTok()
		this.backToks([next])
		const m = next.k === "cs" ? this.meaningOf(next) : undefined
		if (m?.t === "prim" && m.name === "ctz@ifsym") return
		const t = this.needX()
		if (!isSpace(t)) this.backToks([t])
	}

	/** A dimension in pt. */
	scanDimen(): V {
		const { sign, t } = this.scanSigns()
		const iv = this.internalValue(t)
		let factor: V
		if (iv && iv.kind === "dimen") return mulSign(sign, iv.v)
		if (iv) factor = iv.v
		else {
			this.backToks([t])
			factor = this.scanDecimal()
		}
		// units: an internal dimension or a keyword
		const u = this.skipSpaces()
		const uv = this.internalValue(u)
		if (uv) {
			if (uv.kind !== "dimen") this.inputError(`illegal unit at ${this.where()}`)
			return mulSign(sign, op("*", factor, uv.v))
		}
		this.backToks([u])
		this.scanKeyword("true")
		for (const [name, f] of Object.entries(UNITS)) {
			if (this.scanKeyword(name)) {
				this.skipOneSpace()
				return mulSign(sign, op("*", factor, f))
			}
		}
		this.inputError(`illegal unit of measure at ${this.where()}`)
	}

	/** Digits with an optional decimal point (or a symbolic value). */
	private scanDecimal(): V {
		const t = this.needX()
		if (t.k === "sym") return numeric(t.v)
		this.backToks([t])
		let s = ""
		for (;;) {
			const d = this.needX()
			if (d.k === "ch" && d.cat === CAT.other && /[0-9]/.test(d.c)) s += d.c
			else if (d.k === "ch" && d.cat === CAT.other && (d.c === "." || d.c === ",") && !s.includes(".")) s += "."
			else {
				this.backToks([d])
				break
			}
		}
		if (s === "" || s === ".") this.inputError(`missing number at ${this.where()}`)
		return parseFloat(s)
	}

	/** \numexpr / \dimexpr (e-TeX), terminated by \relax or the first token that doesn't fit. */
	scanExpr(kind: "int" | "dimen"): V {
		const v = this.exprSum(kind)
		const t = this.skipSpaces()
		if (!(
			t.k === "cs" &&
			this.meaningOf(t)?.t === "prim" &&
			(this.meaningOf(t) as { name: string }).name === "relax"
		))
			this.backToks([t])
		return v
	}

	private exprSum(kind: "int" | "dimen"): V {
		let v = this.exprTerm(kind)
		for (;;) {
			const t = this.skipSpaces()
			if (t.k === "ch" && t.cat === CAT.other && (t.c === "+" || t.c === "-")) {
				const w = this.exprTerm(kind)
				v = op(t.c === "+" ? "+" : "-", v, w)
				continue
			}
			this.backToks([t])
			return v
		}
	}

	private exprTerm(kind: "int" | "dimen"): V {
		let v = this.exprFactor(kind)
		for (;;) {
			const t = this.skipSpaces()
			if (t.k === "ch" && t.cat === CAT.other && (t.c === "*" || t.c === "/")) {
				const w = this.exprFactor("int")
				if (t.c === "*") v = op("*", v, w)
				else v = kind === "int" ? op("round", op("/", v, w)) : op("/", v, w)
				continue
			}
			this.backToks([t])
			return v
		}
	}

	private exprFactor(kind: "int" | "dimen"): V {
		const t = this.skipSpaces()
		if (t.k === "ch" && t.c === "(") {
			const v = this.exprSum(kind)
			const c = this.skipSpaces()
			if (!(c.k === "ch" && c.c === ")")) throw new TexError("missing ) in expression")
			return v
		}
		this.backToks([t])
		return kind === "int" ? this.scanInt() : this.scanDimen()
	}

	/** Tokens of \the<internal quantity>. */
	theToks(): Tok[] {
		const t = this.needX()
		const m = this.meaningOf(t)
		if (m?.t === "reg") {
			if (m.kind === "toks") return [...(this.st.toks.get(m.idx) ?? [])]
			return valueToks(this.getReg(m.kind, m.idx), m.kind === "dimen" ? "pt" : "")
		}
		if (m?.t === "prim" && m.name === "toks") return [...(this.st.toks.get(this.scanIntConcrete()) ?? [])]
		const iv = this.internalValue(t)
		if (iv) return valueToks(iv.v, iv.kind === "dimen" ? "pt" : "")
		if (t.k === "sym") return [t]
		throw new TexError(`you can't use ${toksToString([t])} after \\the at ${this.where()}`)
	}

	// ---------------------------------------------------------------- assignments

	assignRegister(kind: RegKind, idx: number, global: boolean): void {
		this.scanOptionalEquals()
		if (kind === "toks") {
			const t = this.skipSpaces()
			if (isBgroup(t)) return this.setReg("toks", idx, this.readBalanced(), global)
			const m = this.meaningOf(t)
			if (m?.t === "reg" && m.kind === "toks")
				return this.setReg("toks", idx, this.st.toks.get(m.idx) ?? [], global)
			throw new TexError("missing { for a token register")
		}
		this.setReg(kind, idx, kind === "count" ? this.scanInt() : this.scanDimen(), global)
	}

	/** The register named by the next token (for \advance etc.). */
	scanRegister(): { kind: RegKind; idx: number } {
		const t = this.needX()
		const m = this.meaningOf(t)
		if (m?.t === "reg") return { kind: m.kind, idx: m.idx }
		if (m?.t === "prim" && (m.name === "count" || m.name === "dimen" || m.name === "toks"))
			return { kind: m.name, idx: this.scanIntConcrete() }
		throw new TexError(`not a register: ${toksToString([t])} at ${this.where()}`)
	}

	setAfterAssignment(t: Tok): void {
		this.afterAssignment = t
	}

	// ---------------------------------------------------------------- helpers for natives

	/** Read an argument (raw) the way a macro would. */
	readArg(): Tok[] {
		return this.readUndelimited()
	}

	/** Optional [..] argument (raw), after skipping spaces. */
	readOptArg(): Tok[] | undefined {
		let t = this.needTok()
		while (isSpace(t)) t = this.needTok()
		if (t.k === "ch" && t.c === "[") return this.readDelimited([ch("]")], cs("readOptArg"))
		this.backToks([t])
		return undefined
	}

	/** The expanded text of tokens as a string (for names). */
	expandToString(toks: Tok[]): string {
		return toksToString(
			this.expandFully(toks)
				.map((t) => (t.k === "sym" ? strToks(this.concretize(t.v)) : [t]))
				.flat()
		)
			.replace(/\s+/g, " ")
			.trim()
	}

	/** Expanded text, or the option itself if the text is just one option value (colors etc.). */
	expandToValue(toks: Tok[]): string | V {
		const x = this.expandFully(toks).filter((t) => !isSpace(t))
		if (x.length === 1 && x[0].k === "sym") return x[0].v
		return this.expandToString(toks)
	}

	/** Load a file and run it completely. */
	loadFile(name: string): void {
		const depth = this.input.length
		this.pushFile(name)
		while (this.input.length > depth) {
			const t = this.getX()
			if (!t) break
			this.execute(t)
		}
	}
}

/**
 * The remaining input is the same token sequence (a scanner that read ahead and pushed a token
 * back leaves a different stack with the same tokens).
 */
function sameInput(a: Snapshot, b: Snapshot): boolean {
	let k = 0
	while (
		k < a.input.length &&
		k < b.input.length &&
		a.input[k].src === b.input[k].src &&
		a.input[k].i === b.input[k].i
	)
		k++
	const rest = (s: Snapshot): Tok[] | undefined => {
		const out: Tok[] = []
		for (let j = s.input.length - 1; j >= k; j--) {
			const { src, i } = s.input[j]
			if (src.kind !== "list") return undefined
			out.push(...src.toks.slice(i))
		}
		return out
	}
	const x = rest(a),
		y = rest(b)

	return !!x && !!y && x.length === y.length && x.every((t, i) => t === y[i] || sameTok(t, y[i]))
}

type RegKey = { kind: "count" | "dimen"; idx: number }

/** steps a branch may run past its \fi to meet the other branch */
const JOIN_STEPS = 6

/**
 * Compare two states for a join: the count and dimen registers that differ, or a description of
 * another difference (then the branches cannot be joined).
 */
/** The number that tokens of a branch form (digits, one symbolic value), or undefined. */
function numberOf(toks: Tok[]): V | undefined {
	const t = toks.filter((x) => !isSpace(x))
	if (t.length === 1 && t[0].k === "sym") return t[0].v
	const s = t.map((x) => (x.k === "ch" ? x.c : "?")).join("")
	return /^[-+]?\d+$/.test(s) && !/^[-+]?0\d/.test(s) ? Number(s) : undefined
}

/** A key for a condition that depends only on options and constants ("" otherwise). */
/** The options in the conditions a path decided (see TexError.pathOptions). */
function pathOptions(conds: Map<string, boolean>): string[] {
	const names: string[] = []
	for (const key of [...conds.keys()].reverse())
		for (const m of key.matchAll(/\{"k":"in","name":("(?:[^"\\]|\\.)*")\}/g)) {
			const n = JSON.parse(m[1]) as string
			if (!names.includes(n)) names.push(n)
		}
	return names
}

/** The name of the variable in the condition `<variable> <o> 0` */
function comparedToZero(c: V, o: "==" | ">"): string | undefined {
	if (isNum(c) || c.k !== "op" || c.op !== o || c.a[1] !== 0) return undefined
	const [v] = c.a
	return !isNum(v) && v.k === "var" ? v.name : undefined
}

function condKey(c: V): string {
	const pure = (v: V): boolean => isNum(v) || v.k === "in" || v.k === "str" || (v.k === "op" && v.a.every(pure))
	return pure(c) ? JSON.stringify(c) : ""
}

/** The current value of the item a save entry restores, in the form the entry stores. */
function currentOf(st: State, e: SaveEntry): unknown {
	switch (e.k) {
		case "meaning":
			return st.meanings.get(e.name)
		case "reg":
			return (
				e.kind === "count" ? st.counts
				: e.kind === "dimen" ? st.dimens
				: st.toks).get(e.idx)
		case "box":
			return st.boxes.get(e.idx)
		case "catcode":
			return st.catcodes.get(e.c)
	}
}

/**
 * The save stack of the joined state. A restore that only one branch has (it assigned locally,
 * the other branch didn't assign) is merged if the other branch's current value is the saved
 * old value: restoring it at the group's end is then right for both. (A \global assignment
 * in the other branch would leave a different value, so it is not merged.)
 */
function mergeSave(a: State, b: State): SaveFrame[] | undefined {
	const json = (p: unknown, q: unknown) => JSON.stringify(p) === JSON.stringify(q)
	if (a.save.length !== b.save.length) return undefined
	const out: SaveFrame[] = []
	for (let i = 0; i < a.save.length; i++) {
		const fa = a.save[i],
			fb = b.save[i]
		if (fa.kind !== fb.kind || fa.onEnd !== fb.onEnd || !json(fa.after, fb.after)) return undefined
		const entries = [...fa.entries]
		for (const eb of fb.entries) {
			const ea = fa.entries.find((x) => sameItem(x, eb))
			if (ea) {
				if (!json(ea, eb)) return undefined
			} else if (json(currentOf(a, eb), eb.old)) entries.push(eb)
			else return undefined
		}
		for (const ea of fa.entries)
			if (!fb.entries.some((x) => sameItem(x, ea)) && !json(currentOf(b, ea), ea.old)) return undefined
		out.push({ ...fa, entries, after: [...fa.after] })
	}
	return out
}

/**
 * Macros that code sets each time before it reads them (the label and pin code of muxdemux, the counter of a loop, the
 * entries of a transformation). If they differ after the branches of a join, they are undefined: reading one would be an
 * error, not a wrong drawing.
 */
const SCRATCH_MACROS = new Set(["@@thislabel", "value", "pgfmathcounter", "a", "b", "temp"])
/** Macros with the name of a shape, which can depend on an option: the negation circle of muxdemux pins */
const SHAPE_MACROS = new Set(["@@notcirc"])

/** The name that a macro of SHAPE_MACROS holds, or the choice between names of an earlier join */
function macroShape(m: Meaning): V | undefined {
	if (m.t !== "macro" || m.params.length) return undefined
	if (m.body.length === 1 && m.body[0].k === "sym") return m.body[0].v
	return m.body.every((t) => t.k === "ch") ? str(toksToString(m.body)) : undefined
}

/** a macro whose number differs between the branches of a join */
interface MacroJoin {
	name: string
	meaning: Extract<Meaning, { t: "macro" }>
	yes: V
	no: V
}

/**
 * The number a parameterless macro holds: digits, or one symbolic value (without variables unless
 * `vars`: for a join, a variable may exist in one branch only).
 */
export function macroNumber(m: Meaning | undefined, vars = false): V | undefined {
	if (!m || m.t !== "macro" || m.params.length) return undefined
	const t = m.body.filter((x) => !isSpace(x))
	if (t.length === 1 && t[0].k === "sym") return !vars && usesVariables(t[0].v) ? undefined : t[0].v
	const s = t.map((x) => (x.k === "ch" && x.cat === CAT.other ? x.c : "?")).join("")
	// digits with a leading zero (`0110000`, seven segment bits) are text, not a number
	if (/^0\d+$/.test(s)) return str(s)
	return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) && !/^[-+]?0\d/.test(s) ? Number(s) : undefined
}
// a variable may be defined in one branch only
const usesVariables = (v: V): boolean => !isNum(v) && (v.k === "var" || (v.k === "op" && v.a.some(usesVariables)))

function joinDiff(
	a: Snapshot,
	b: Snapshot
): { regs: RegKey[]; macros: MacroJoin[]; scratch: string[]; save: SaveFrame[]; ext: unknown[] } | string {
	const regs: RegKey[] = []
	const macros: MacroJoin[] = []
	const scratch: string[] = []
	for (const k of a.state.meanings.changedKeys(b.state.meanings)) {
		const m = a.state.meanings.get(k),
			n = b.state.meanings.get(k)
		if (m !== n && SCRATCH_MACROS.has(k)) {
			scratch.push(k)
			continue
		}
		if (m === n || m?.t !== "macro" || n?.t !== "macro" || !!m.long !== !!n.long || !!m.prot !== !!n.prot) continue
		const get = SHAPE_MACROS.has(k) ? macroShape : macroNumber
		const x = get(m),
			y = get(n)
		if (x === undefined || y === undefined || JSON.stringify(x) === JSON.stringify(y)) continue
		macros.push({ name: k, meaning: m, yes: x, no: y })
	}
	const json = (p: unknown, q: unknown) => JSON.stringify(p) === JSON.stringify(q)
	for (const kind of ["count", "dimen"] as const) {
		const m = kind === "count" ? a.state.counts : a.state.dimens
		const n = kind === "count" ? b.state.counts : b.state.dimens
		for (const idx of new Set([...m.keys(), ...n.keys()])) {
			const v = m.get(idx) ?? 0,
				w = n.get(idx) ?? 0
			if (v !== w && !json(v, w)) regs.push({ kind, idx })
		}
	}
	const save = mergeSave(a.state, b.state)
	if (!save) return "save stack"
	// extension states that differ must merge (named nodes drawn in one branch only)
	const ext: unknown[] = []
	for (let i = 0; i < a.ext.length; i++) {
		const x = a.ext[i],
			y = b.ext[i].v
		const m = x.eq(x.v, y) ? x.v : x.merge?.(x.v, y)
		if (m === undefined) return "extension state (named nodes)"
		ext.push(m)
	}
	// everything else must agree (registers compared above are made equal for this check)
	const aa: Snapshot = { ...a, state: { ...a.state, save }, ext: [] }
	const bb: Snapshot = {
		...b,
		state: { ...b.state, counts: a.state.counts, dimens: a.state.dimens, varCounter: a.state.varCounter, save },
	}
	const d = stateDiff(aa, bb, new Set([...macros.map((m) => m.name), ...scratch]))
	return d ? d : { regs, macros, scratch, save, ext }
}

/** Where two snapshots differ in TeX state (statements and variable counter aside), or "". */
/** The first macro that differs; only keys changed since the maps share their layers are compared. */
function macroDiff(
	m: CowMap<string, Meaning>,
	n: CowMap<string, Meaning>,
	eq: (p: unknown, q: unknown) => boolean,
	ignore?: Set<string>
) {
	for (const k of m.changedKeys(n)) {
		if (ignore?.has(k)) continue
		const v = m.get(k),
			w = n.get(k)
		if (v !== w && (v === undefined || w === undefined || !eq(v, w))) return `macro ${k}`
	}
	return ""
}

function stateDiff(a: Snapshot, b: Snapshot, ignoreMacros?: Set<string>): string {
	const x = a.state,
		y = b.state
	const mapDiff = <T>(what: string, m: Map<unknown, T>, n: Map<unknown, T>, eq: (p: T, q: T) => boolean) => {
		for (const [k, v] of m) {
			const w = n.get(k)
			if (w !== v && (w === undefined || !eq(v, w))) return `${what} ${String(k)}`
		}
		for (const k of n.keys()) if (!m.has(k)) return `${what} ${String(k)}`
		return ""
	}
	const json = (p: unknown, q: unknown) => JSON.stringify(p) === JSON.stringify(q)
	if (!sameInput(a, b)) return "input"
	return (
		macroDiff(x.meanings, y.meanings, json, ignoreMacros) ||
		mapDiff("count", x.counts, y.counts, json) ||
		mapDiff("dimen", x.dimens, y.dimens, json) ||
		mapDiff("toks", x.toks, y.toks, json) ||
		mapDiff("box", x.boxes, y.boxes, json) ||
		mapDiff("catcode", x.catcodes, y.catcodes, (p, q) => p === q) ||
		mapDiff("loopvar", x.loopVars, y.loopVars, (p, q) => p === q) ||
		(json(x.cond, y.cond) ? "" : "cond") ||
		(json(x.save, y.save) ? "" : "save stack")
	)
}

function sameItem(a: SaveEntry, b: SaveEntry): boolean {
	if (a.k !== b.k) return false
	switch (a.k) {
		case "meaning":
			return a.name === (b as typeof a).name
		case "reg":
			return a.kind === (b as typeof a).kind && a.idx === (b as typeof a).idx
		case "box":
			return a.idx === (b as typeof a).idx
		case "catcode":
			return a.c === (b as typeof a).c
	}
}

function sameTok(a: Tok, b: Tok): boolean {
	if (a.k === "cs" && b.k === "cs") return a.name === b.name && !!a.active === !!b.active
	if (a.k === "ch" && b.k === "ch") return a.c === b.c && a.cat === b.cat
	return a === b
}

function mulSign(sign: 1 | -1, v: V): V {
	return sign === 1 ? v : op("neg", v)
}

/** Convert `#n` in a raw body to parameter tokens and `##` to `#`. */
export function paramsInBody(raw: Tok[]): Tok[] {
	const out: Tok[] = []
	for (let i = 0; i < raw.length; i++) {
		const t = raw[i]
		if (t.k === "ch" && t.cat === CAT.param) {
			const d = raw[i + 1]
			if (d && d.k === "ch" && d.cat === CAT.param) {
				out.push(d)
				i++
				continue
			}
			if (d && d.k === "ch" && /[1-9]/.test(d.c)) {
				out.push({ k: "param", n: Number(d.c) })
				i++
				continue
			}
		}
		out.push(t)
	}
	return out
}

// ------------------------------------------------------------------------------------------ //
// Primitives

function installPrimitives(e: Engine): void {
	const P = (name: string, fn: PrimFn) => e.definePrim(name, fn)
	const noop: PrimFn = () => {}
	for (const n of ["relax", "par", "ignorespaces", "nobreak", "penalty@", "indent", "noindent", "leavevmode"])
		P(n, noop)
	P("ignorespaces", () => {
		const t = e.skipSpaces()
		e.backToks([t])
	})

	// prefixes
	const prefixed =
		(key: keyof Prefix): PrimFn =>
		(e, _self, prefix) => {
			const t = e.needX()
			e.execute(t, { ...prefix, [key]: true })
		}
	P("global", prefixed("global"))
	P("long", prefixed("long"))
	P("protected", prefixed("prot"))
	P("outer", prefixed("long"))
	P("immediate", (e, _s, prefix) => e.execute(e.needX(), prefix))

	// definitions
	const defLike =
		(expand: boolean, global: boolean): PrimFn =>
		(e, _s, prefix) => {
			const t = e.needTok()
			if (t.k !== "cs") throw new TexError("missing control sequence after \\def")
			const d = e.readDefinitionWith(expand)
			e.setMeaningTok(
				t,
				{ t: "macro", params: d.params, body: d.body, long: prefix.long, prot: prefix.prot },
				global || prefix.global
			)
		}
	P("def", defLike(false, false))
	P("gdef", defLike(false, true))
	P("edef", defLike(true, false))
	P("xdef", defLike(true, true))

	P("let", (e, _s, prefix) => {
		const t = e.needTok()
		if (t.k !== "cs") throw new TexError("missing control sequence after \\let")
		let v = e.needTok()
		while (isSpace(v)) v = e.needTok()
		if (v.k === "ch" && v.c === "=" && v.cat === CAT.other) {
			v = e.needTok()
			if (isSpace(v)) v = e.needTok()
		}
		e.setMeaningTok(t, letMeaning(e, v), prefix.global)
	})
	P("futurelet", (e, _s, prefix) => {
		const t = e.needTok() as CsTok
		const a = e.needTok()
		const b = e.needTok()
		e.setMeaningTok(t, letMeaning(e, b), prefix.global)
		e.backToks([a, b])
	})

	// registers by number
	for (const kind of ["count", "dimen", "toks"] as const) {
		P(kind, (e, _s, prefix) => e.assignRegister(kind, e.scanIntConcrete(), prefix.global))
		P(`${kind}def`, (e, _s, prefix) => {
			const t = e.needTok() as CsTok
			e.scanOptionalEquals()
			e.setMeaningTok(t, { t: "reg", kind, idx: e.scanIntConcrete() }, prefix.global)
		})
	}
	P("chardef", (e, _s, prefix) => {
		const t = e.needTok() as CsTok
		e.scanOptionalEquals()
		e.setMeaningTok(t, { t: "chardef", v: e.scanIntConcrete() }, prefix.global)
	})
	P("mathchardef", (e, _s, prefix) => {
		const t = e.needTok() as CsTok
		e.scanOptionalEquals()
		e.setMeaningTok(t, { t: "chardef", v: e.scanIntConcrete() }, prefix.global)
	})
	P("catcode", (e) => {
		const c = String.fromCharCode(e.scanIntConcrete())
		e.scanOptionalEquals()
		const v = e.scanIntConcrete()
		e.setCatcode(c, v) // catcode changes are rare in CircuiTikZ; not saved by groups here
	})

	// arithmetic
	P("advance", (e, _s, prefix) => {
		const r = e.scanRegister()
		e.scanKeyword("by")
		if (r.kind === "toks") throw new TexError("\\advance on a token register")
		const cur = e.getReg(r.kind, r.idx)
		const add = r.kind === "count" ? e.scanInt() : e.scanDimen()
		e.setReg(r.kind, r.idx, op("+", cur, add), prefix.global)
	})
	P("multiply", (e, _s, prefix) => {
		const r = e.scanRegister()
		e.scanKeyword("by")
		if (r.kind === "toks") throw new TexError("\\multiply on a token register")
		e.setReg(r.kind, r.idx, op("*", e.getReg(r.kind, r.idx), e.scanInt()), prefix.global)
	})
	P("divide", (e, _s, prefix) => {
		const r = e.scanRegister()
		e.scanKeyword("by")
		if (r.kind === "toks") throw new TexError("\\divide on a token register")
		const q = op("/", e.getReg(r.kind, r.idx), e.scanInt())
		// TeX truncates towards zero (in sp for dimensions, which is far below our tolerance)
		e.setReg(r.kind, r.idx, r.kind === "count" ? op("trunc", q) : q, prefix.global)
	})

	// groups
	P("begingroup", (e) => e.beginGroup("semi"))
	P("endgroup", (e) => e.endGroup("semi"))
	P("aftergroup", (e) => {
		const t = e.needTok()
		const top = e.st.save[e.st.save.length - 1]
		if (top) top.after.push(t)
	})
	P("afterassignment", (e) => e.setAfterAssignment(e.needTok()))

	// expandable primitives
	P("expandafter", (e) => {
		const a = e.needTok()
		const b = e.needTok()
		if (e.isExpandable(b)) e.expandTok(b as CsTok)
		else e.backToks([b])
		e.backToks([a])
	})
	P("noexpand", (e) => {
		const t = e.needTok()
		e.backToks([e.isExpandable(t) ? { ...(t as CsTok), noexp: true } : t])
	})
	P("csname", (e) => {
		const parts = e.csnameParts()
		const label = e.openKey(parts)
		if (label) return e.backToks([{ k: "sym", v: op("key", ...label) }])
		const name = parts.map((x) => (typeof x === "string" ? x : e.concretize(x))).join("")
		if (e.reads && name.startsWith("pgfk@")) e.reads.add(`key ${name.slice(5)}`)
		if (!e.isDefined(name)) e.st.meanings.set(name, { t: "prim", name: "relax" })
		e.backToks([cs(name)])
	})
	P("string", (e) => {
		const t = e.needTok()
		e.backToks(
			strToks(
				t.k === "cs" ?
					t.active ?
						t.name
					:	`\\${t.name}`
				:	toksToString([t])
			)
		)
	})
	P("number", (e) => e.backToks(valueToks(e.scanInt(), "")))
	P("romannumeral", (e) => {
		const n = e.scanIntConcrete()
		e.backToks(strToks(n > 0 ? roman(n) : ""))
	})
	P("the", (e) => e.backToks(e.theToks()))
	P("unexpanded", (e) => e.backToks(e.readGeneralText()))
	P("detokenize", (e) => e.backToks(strToks(toksToString(e.readGeneralText()))))
	P("meaning", (e) => {
		const t = e.needTok()
		e.backToks(strToks(JSON.stringify(e.meaningOf(t) ?? "undefined")))
	})
	P("jobname", (e) => e.backToks(strToks("ctikz")))
	P("input", (e) => {
		let name = ""
		for (;;) {
			const t = e.needX()
			if (t.k === "ch" && t.cat !== CAT.space && !isBgroup(t) && !isEgroup(t)) name += t.c
			else {
				if (!isSpace(t)) e.backToks([t])
				break
			}
		}
		e.pushFile(name)
	})
	P("endinput", (e) => {
		for (let i = e.input.length - 1; i >= 0; i--) {
			const s = e.input[i]
			if (s.kind === "file") {
				s.endInput()
				return
			}
		}
	})

	// conditionals
	// a boolean option: the flag's meaning names the parameter
	P("ctz@ifsym", (e, self) => {
		const name = e.flagParams.get(self.name)
		if (!name) throw new TexError(`\\${self.name} is not a boolean option`)
		if (e.reads) e.reads.add(`flag ${self.name}`)
		e.conditionalV(input(name))
	})
	P("ctz@ifvalue", (e) => {
		const t = e.needTok()
		if (t.k !== "sym") throw new TexError("\\ctz@ifvalue needs a symbolic value")
		e.conditionalV(t.v)
	})
	P("iftrue", (e, self) => {
		if (e.reads && self.name !== "iftrue") e.reads.add(`flag ${self.name}`)
		e.conditionalV(1)
	})
	P("iffalse", (e, self) => {
		if (e.reads && self.name !== "iffalse") e.reads.add(`flag ${self.name}`)
		e.conditionalV(0)
	})
	P("else", (e) => e.condElse("else"))
	P("or", (e) => e.condElse("or"))
	P("fi", (e) => e.condFi())
	P("unless", (e) => {
		const t = e.needTok() as CsTok
		e.unlessNext = true
		e.expandTok(t)
	})
	P("ifnum", (e) => e.conditionalV(compare(e, "int")))
	P("ifdim", (e) => e.conditionalV(compare(e, "dimen")))
	P("ifodd", (e) => e.conditionalV(op("!=", op("mod", e.scanInt(), 2), 0)))
	P("ifcase", (e) => {
		const n = e.scanInt()
		if (isNum(n)) e.ifcase(n)
		else e.ifcaseSymbolic(n)
	})
	P("ifx", (e) => {
		const a = e.needTok()
		const b = e.needTok()
		e.conditionalV(ifxCond(e, a, b))
	})
	P("if", (e) => {
		const a = e.needX()
		const b = e.needX()
		e.conditionalV(charCode(a) === charCode(b) ? 1 : 0)
	})
	P("ifcat", (e) => {
		const a = e.needX()
		const b = e.needX()
		const cat = (t: Tok) =>
			t.k === "ch" ? t.cat
			: t.k === "cs" ? 16
			: 17
		e.conditionalV(cat(a) === cat(b) ? 1 : 0)
	})
	P("ifcsname", (e) => e.conditionalV(e.ifcsname()))
	P("ifdefined", (e) => {
		const t = e.needTok()
		e.conditionalV(t.k === "cs" && e.meaningOf(t) ? 1 : 0)
	})
	for (const n of ["ifmmode", "ifvmode", "ifinner", "ifvoid", "ifhbox", "ifvbox", "ifeof"])
		P(n, (e) => {
			if (n === "ifvoid" || n === "ifhbox" || n === "ifvbox" || n === "ifeof") e.scanIntConcrete()
			e.conditionalV(0)
		})
	P("ifhmode", (e) => e.conditionalV(0))
	P("ifincsname", (e) => e.conditionalV(0))

	// e-TeX quantities that are only valid after \the or in scanning
	for (const n of ["numexpr", "dimexpr", "wd", "ht", "dp", "lastpenalty", "inputlineno"])
		P(n, () => {
			throw new TexError(`\\${n} used as a command`)
		})

	// output: ignored
	P("message", (e) => e.log.push(`message: ${toksToString(e.expandFully(e.readGeneralText()))}`))
	P("write", (e) => {
		e.scanInt()
		e.readGeneralText()
	})
	P("errmessage", (e) => {
		const msg = toksToString(e.expandFully(e.readGeneralText()))
		const ctx = e.ctxStack[e.ctxStack.length - 1]
		if (e.errorPaths && ctx?.kind === "explore") {
			// in a join attempt the branch can't end alone: fork instead
			if (ctx.joinDepth > 0) throw new JoinAbort("error")
			throw new PathError(msg.replace(/‹sym›/g, "the requested number"))
		}
		throw new TexError(`\\errmessage: ${msg}`)
	})
}

function letMeaning(e: Engine, v: Tok): Meaning | undefined {
	if (v.k === "cs") {
		const m = e.meaningOf(v)
		return m
	}
	return { t: "char", tok: v }
}

function charCode(t: Tok): string {
	if (t.k === "ch") return t.c
	if (t.k === "cs") return `\\cs`
	return "?"
}

function compare(e: Engine, kind: "int" | "dimen"): V {
	const a = kind === "int" ? e.scanInt() : e.scanDimen()
	const r = e.skipSpaces()
	if (!(r.k === "ch" && (r.c === "<" || r.c === "=" || r.c === ">")))
		e.inputError(`missing = inserted for \\if${kind === "int" ? "num" : "dim"} at ${e.where()}`)
	const b = kind === "int" ? e.scanInt() : e.scanDimen()
	return op(r.c === "=" ? "==" : (r.c as "<" | ">"), a, b)
}

function meaningEq(a: Meaning | undefined, b: Meaning | undefined): boolean {
	if (a === b) return true
	if (!a || !b || a.t !== b.t) return false
	switch (a.t) {
		case "macro": {
			const bm = b as typeof a
			return !!a.long === !!bm.long && symToksEq(a.params, bm.params) && symToksEq(a.body, bm.body)
		}
		case "prim":
		case "native":
			return a.name === (b as typeof a).name
		case "char":
			return sameTok(a.tok, (b as typeof a).tok)
		case "reg":
			return a.kind === (b as typeof a).kind && a.idx === (b as typeof a).idx
		case "chardef":
			return a.v === (b as typeof a).v
	}
}

/** Token lists equal; symbolic values compare by their expression. */
function symToksEq(a: Tok[], b: Tok[]): boolean {
	if (a.length !== b.length) return false
	for (let i = 0; i < a.length; i++) {
		const x = a[i],
			y = b[i]
		if (x.k === "sym" && y.k === "sym") {
			if (exprToString(x.v) !== exprToString(y.v)) return false
		} else if (!sameTok(x, y)) return false
	}
	return true
}

/** \ifx as a condition: a macro holding one symbolic value compared with text becomes `value == "text"` */
function ifxCond(e: Engine, a: Tok, b: Tok): V {
	if (a.k === "cs" && b.k === "cs" && !a.noexp && !b.noexp) {
		const ma = e.meaningOf(a),
			mb = e.meaningOf(b)
		if (ma?.t === "macro" && mb?.t === "macro" && !!ma.long === !!mb.long && symToksEq(ma.params, mb.params)) {
			const c = symbolicEq(e, ma.body, mb.body) ?? symbolicEq(e, mb.body, ma.body)
			if (c !== undefined) return c
		}
	}
	return ifxEqual(e, a, b) ? 1 : 0
}

function symbolicEq(e: Engine, x: Tok[], y: Tok[]): V | undefined {
	// `x<option>` compared with `x` (the test for an empty option)
	while (x.length > 1 && y.length && x[0].k === "ch" && sameTok(x[0], y[0])) {
		x = x.slice(1)
		y = y.slice(1)
	}
	if (x.length !== 1 || x[0].k !== "sym" || y.some((t) => t.k !== "ch")) return undefined
	const text = toksToString(y)
	const v = x[0].v
	// a choice this path has already fixed
	const known = !isNum(v) && v.k === "in" ? e.st.known.get(v.name) : undefined
	if (known !== undefined) return known === text ? 1 : 0
	// the text of a split value compares as text, as \ifx compares tokens
	return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(text) && !/^[-+]?0\d/.test(text) && !isText(v) ?
			op("==", v, Number(text))
		:	op("==", v, str(text))
}

function ifxEqual(e: Engine, a: Tok, b: Tok): boolean {
	if (a.k === "cs" && b.k === "cs") {
		const ma = a.noexp ? { t: "prim" as const, name: "relax" } : e.meaningOf(a)
		const mb = b.noexp ? { t: "prim" as const, name: "relax" } : e.meaningOf(b)
		return meaningEq(ma, mb)
	}
	if (a.k === "cs" || b.k === "cs") {
		const c = (a.k === "cs" ? a : b) as CsTok
		const o = a.k === "cs" ? b : a
		const m = e.meaningOf(c)
		return m?.t === "char" && sameTok(m.tok, o)
	}
	if (a.k === "sym" || b.k === "sym") return symToksEq([a], [b])
	return sameTok(a, b)
}

function roman(n: number): string {
	const table: [number, string][] = [
		[1000, "m"],
		[900, "cm"],
		[500, "d"],
		[400, "cd"],
		[100, "c"],
		[90, "xc"],
		[50, "l"],
		[40, "xl"],
		[10, "x"],
		[9, "ix"],
		[5, "v"],
		[4, "iv"],
		[1, "i"],
	]
	let s = ""
	for (const [v, r] of table)
		while (n >= v) {
			s += r
			n -= v
		}
	return s
}

export { SPACE, cs, ch }
export type { Expr }
