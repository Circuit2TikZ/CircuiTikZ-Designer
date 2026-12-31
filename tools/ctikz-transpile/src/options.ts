import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { header } from "./codegen.ts"
import { DIRECTION, input, MACRO_PARAMS, type V, OUTER } from "./ir.ts"
import { ctikzVersion, load } from "./load.ts"
import type { OptionTable, ParamKind, ValueExpr } from "../../../src/scripts/ctikz/optstore.ts"
import { freeParams, TEXT_KEYS, TIKZ_NUMBERS } from "./transpile.ts"
import type { Engine, Snapshot } from "./tex/engine.ts"
import { ch, cs, strToks, toksToString, type Tok } from "./tex/tokens.ts"

// Option handlers: what each pgfkeys key with code (`.code`, `.style`, `.add code`, `.is if`,
// `.is choice`) does to the shape parameters. Every key runs once, in the state where all options
// are symbolic inputs (freeParams "all"); the parameters that differ afterwards are its effect.
// A value is passed as the placeholder input VALUE, so `zigs=#1` gives the template "#1".

/** the placeholder for a key's value */
export const VALUE = "@value"

/**
 * What a key does. `set`: parameter -> new value, a template in which `#1` is the key's value
 * (or a boolean for flags). `choice`: `K=v` runs `K/v`. `tikz`: TikZ keys it passes on that
 * the shapes don't read (`to path`, `shape`, colors of TikZ itself), for information.
 */
export interface Handler {
	set?: Record<string, string | boolean | { expr: ValueExpr }>
	/** keys whose code this key redefines, analyzed in the state after it ran */
	restyle?: Record<string, Handler>
	choice?: true
	/** the value is a length: converted to pt before it replaces `#1` */
	length?: true
	/**
	 * macros it changes that are not parameters (styles like `american` that set
	 * \pgf@circ@…@style): the generated shapes have them fixed, so the key is not supported
	 */
	other?: string[]
	/** `.is if`: the flag parameter, true unless the value is `false` */
	flag?: string
	tikz?: string[]
	/** a path style: the shape on the path */
	path?: string
	/** the value is a list of keys below this path (`muxdemux def={NL=2}`) */
	list?: string
}

export interface OptionsResult {
	/** every parameter of the all-free state, with its kind */
	params: Record<string, ParamKind>
	handlers: Record<string, Handler>
	/** keys that could not be analyzed, with the reason */
	failed: Record<string, string>
}

const sym = (name: string): Tok => ({ k: "sym", v: input(name) })
const PARAM = "pgfk@/tikz/circuitikz/"
/** Parameters that have to be whole numbers, most of them because the shapes draw something so many times, see ParamKind */
const COUNTS =
	/^(number|inner) inputs$|^multipoles\/(dipchip|qfpchip)\/num pins$|^multipoles\/muxdemux\/N[LRBT]$|^multipoles\/external pad fraction$|^blocks\/gridnode\/gridlines$|^multipoles\/rotary\/channels$|^tripoles\/bjt\/(emitters|collectors)$|^tubes\/anodes$/
/** scratch macros of pgfkeys, pgfmath and CircuiTikZ's own temporaries */
const SCRATCH = /^(pgfkeys|pgfmath|pgf@temp|pgfutil|pgf@x|pgf@y|tikz@temp)|@@|^@|tmp/

/** operations that optstore.ts evalExpr computes */
const EXPR_OPS = new Set(["+", "-", "*", "/", "neg", "==", "!=", "<", ">", "?:"])
const exprOk = (v: V): boolean =>
	typeof v === "number" || v.k === "in" || v.k === "str" || (v.k === "op" && EXPR_OPS.has(v.op) && v.a.every(exprOk))

/**
 * A key value body as a template: the placeholder becomes `#1`; a computed value (a macro that
 * \pgfmathsetmacro set, stored by name like `piezoelectric/width=\pgfcirc@@double`) is read as
 * TeX reads it later, its meaning now, and becomes an expression. Undefined if it is neither.
 */
function template(e: Engine, body0: Tok[], isText = false): string | { expr: ValueExpr } | undefined {
	// LaTeX code to typeset stays as it is, so that `\\ctikztextnot{Q}` remains readable in the table
	if (isText) {
		const known = body0.every(
			(t) => t.k !== "sym" || (typeof t.v === "object" && t.v.k === "in" && t.v.name === VALUE)
		)
		return known ? body0.map((t) => (t.k === "sym" ? "#1" : toksToString([t]))).join("") : undefined
	}
	// macros without parameters stand for their meaning
	let body = body0
	for (let depth = 0; depth < 4 && body.some((t) => t.k === "cs"); depth++)
		body = body.flatMap((t) => {
			const m = t.k === "cs" ? e.meaningOf(t) : undefined
			return m?.t === "macro" && !m.params.length ? m.body : [t]
		})
	const x = body.filter((t) => !(t.k === "ch" && t.c === " "))
	if (x.length === 1 && x[0].k === "sym") {
		const v = x[0].v as V
		if (typeof v === "object" && v.k === "in" && v.name === VALUE) return "#1"
		return exprOk(v) ? { expr: v as ValueExpr } : undefined
	}
	let out = ""
	for (const t of body) {
		if (t.k === "sym") {
			const v = t.v as V
			if (typeof v === "object" && v.k === "in" && v.name === VALUE) out += "#1"
			else return undefined
		} else if (t.k === "ch") out += t.c
		else return undefined
	}
	return out.trim()
}

/** the keys with code below /tikz (including /tikz/circuitikz) */
function codeKeys(e: Engine): string[] {
	const out: string[] = []
	for (const n of e.st.meanings.keys())
		if (n.startsWith("pgfk@/tikz/") && n.endsWith("/.@cmd")) out.push(n.slice("pgfk@".length, -"/.@cmd".length))
	return out.sort()
}

/** The shape that a path style (`to path=\\csname pgf@circ@…@path\\endcsname`) puts in the middle of the path */
function pathShape(e: Engine, h: Handler): string | undefined {
	const toPath = h.tikz?.find((t) => t.startsWith("/tikz/to path="))
	if (!toPath) return undefined
	const find = (code: string) =>
		/\\pgf@circ@bipole@path \{([^}]*)\}/.exec(code)?.[1].concat("shape") ??
		/\\pgf@circ@bipole@path@base \{\}\{[^}]*\}\{([^}]*)\}/.exec(code)?.[1]
	const direct = find(toPath)
	if (direct) return direct
	const name = /pgf@circ@.*@path(?![A-Za-z@])/.exec(toPath)?.[0]
	const m = name ? e.meaning(name) : undefined
	return m?.t === "macro" ? find(toksToString(m.body)) : undefined
}

export function analyzeOptions(): OptionsResult {
	const loaded = load()
	const { e, pgf, keys } = loaded
	const { params, lengthKeys } = freeParams(e, pgf, "all")
	const flags = new Map(e.flagParams) // \iffoo -> parameter
	// the symbolic body of each value parameter, to see whether a key changed it
	const valueBody = new Map<string, string>()
	for (const k of Object.keys(params))
		if (!flags.has(k)) {
			const m = e.meaning(`pgfk@/tikz/circuitikz/${k}`)
			if (m?.t === "macro") valueBody.set(k, JSON.stringify(m.body))
		}
	const rlenM = e.meaning("pgf@circ@Rlen")
	if (rlenM?.t !== "reg") throw new Error("no \\pgf@circ@Rlen")
	const rlenReg = rlenM.idx
	const rlenBefore = JSON.stringify(e.getReg("dimen", rlenReg))
	const base = e.snapshot()
	const handlers: Record<string, Handler> = {}
	const failed: Record<string, string> = {}
	const slow: string[] = []
	/** The handler of a key run in the state `start`, or why it could not be analyzed. */
	const analyze = (key: string, start: Snapshot): { h?: Handler; fail?: string } => {
		const t0 = performance.now()
		if (process.env.TRACE) console.log(key)
		const code = e.meaning(`pgfk@${key}/.@cmd`)
		const body = code?.t === "macro" ? toksToString(code.body) : ""
		// `.is choice`: K=v runs the subkey K/v (analyzed on its own)
		if (body.startsWith("\\ctz@pgfkeys@choice")) {
			return { h: { choice: true } }
		}
		// `.is if`: \ctz@pgfkeys@if{name}
		const isIf = /^\\ctz@pgfkeys@if \{([^}]*)\}/.exec(body)
		if (isIf) {
			const name = flags.get(`if${isIf[1]}`)
			return name ? { h: { flag: name } } : { fail: `flag \\if${isIf[1]} is not a parameter` }
		}
		// a list of other keys: \pgfqkeys{\circuitikzbasekey/multipoles/muxdemux}{#1}
		const list = /^\\pgfqkeys \{\\circuitikzbasekey ?(\/[^{}\\]+)\}\{#1\}$/.exec(body)
		if (list) return { h: { list: `/tikz/circuitikz${list[1]}` } }
		// a key that uses its value gets the placeholder; else it runs with its default or none
		const takesValue = body.includes("#1")
		// like TikZ (\pgfqkeys{/tikz}{…}) and \ctikzset: styles continue relative to the parent path
		const parent = key.startsWith("/tikz/circuitikz/") ? "/tikz/circuitikz" : "/tikz"
		const run = (length: boolean) => {
			const value = length ? [sym(VALUE), ...strToks("pt")] : [sym(VALUE)]
			const arg: Tok[] = [...strToks(key.slice(parent.length + 1)), ...(takesValue ? [ch("="), ...value] : [])]
			const leaves: Handler[] = []
			e.restore(start)
			keys.unknownLog = []
			e.explore(
				() =>
					e.execToks([
						cs("pgfqkeys"),
						ch("{", 1),
						...strToks(parent),
						ch("}", 2),
						ch("{", 1),
						...arg,
						ch("}", 2),
					]),
				() => {
					const h: Handler = {}
					const set: NonNullable<Handler["set"]> = {}
					for (const [flag, name] of flags) {
						const m = e.meaning(flag)
						if (m?.t !== "prim" || (m.name !== "iftrue" && m.name !== "iffalse")) continue
						if (JSON.stringify(m) !== JSON.stringify(start.state.meanings.get(flag)))
							set[name] = m.name === "iftrue"
					}
					for (const k of valueBody.keys()) {
						const m = e.meaning(`pgfk@/tikz/circuitikz/${k}`)
						const before = start.state.meanings.get(`pgfk@/tikz/circuitikz/${k}`)
						if (
							m?.t !== "macro" ||
							before?.t !== "macro" ||
							JSON.stringify(m.body) === JSON.stringify(before.body)
						)
							continue
						const t = template(e, m.body, TEXT_KEYS.test(k))
						if (t === undefined)
							throw new Error(`${k} gets a value that is not text: ${toksToString(m.body)}`)
						set[k] = t
					}
					for (const [macro, { name }] of Object.entries(MACRO_PARAMS)) {
						const m = e.meaning(macro)
						if (m?.t === "macro" && JSON.stringify(m) !== JSON.stringify(start.state.meanings.get(macro)))
							set[name] = toksToString(m.body).trim()
					}
					// the bipole length is a register (\pgf@circ@Rlen), not a key value
					const rlen = e.getReg("dimen", rlenReg)
					if (JSON.stringify(rlen) !== rlenBefore) {
						if (typeof rlen === "number") set["bipoles/length"] = String(rlen)
						else if (rlen.k === "in" && rlen.name === VALUE) set["bipoles/length"] = "#1"
						else throw new Error(`bipoles/length gets ${JSON.stringify(rlen).slice(0, 80)}`)
					}
					const other = [...e.st.meanings.changedKeys(start.state.meanings)].filter((n) => {
						if (
							SCRATCH.test(n) ||
							flags.has(n) ||
							n in MACRO_PARAMS ||
							valueBody.has(n.slice(PARAM.length))
						)
							return false
						const [a, b] = [e.st.meanings.get(n), start.state.meanings.get(n)]
						return JSON.stringify(a) !== JSON.stringify(b)
					})
					if (Object.keys(set).length) h.set = set
					if (other.length) h.other = other.sort()
					if (length) h.length = true
					if (keys.unknownLog.length) h.tikz = [...new Set(keys.unknownLog)]
					leaves.push(h)
				},
				// an option that branches this much on others is not a fixed effect anyway
				16
			)
			return leaves
		}
		let leaves: Handler[]
		try {
			try {
				leaves = run(false)
			} catch (err) {
				// a value that is assigned to a dimen needs a unit
				if (!takesValue || !/illegal unit|missing number/.test((err as Error).message)) throw err
				leaves = run(true)
			}
		} catch (err) {
			return { fail: String((err as Error).message).slice(0, 160) }
		}
		if (performance.now() - t0 > 200) slow.push(`${key}: ${(performance.now() - t0).toFixed(0)} ms`)
		if (leaves.length !== 1) return { fail: `depends on other options (${leaves.length} cases)` }
		return leaves[0].set || leaves[0].tikz || leaves[0].other ? { h: leaves[0] } : {}
	}
	for (const key of codeKeys(e)) {
		const r = analyze(key, base)
		const path = r.h && pathShape(e, r.h)
		if (path) r.h!.path = path
		if (r.h) handlers[key] = r.h
		else if (r.fail) failed[key] = r.fail
	}
	// these keys only store their value, but the options of a node are searched in /tikz
	for (const key of TIKZ_NUMBERS) if (key in params) handlers[`/tikz/${key}`] ??= { set: { [key]: "#1" } }
	// The base state has the american ports: only after another style it shows which keys `american ports` redefines
	e.restore(base)
	e.execToks([cs("ctikzset"), ch("{", 1), ...strToks("logic ports=ieee"), ch("}", 2)])
	const ieee = e.snapshot()
	for (const key of Object.keys(handlers).filter((k) =>
		/^\/tikz\/(circuitikz\/logic ports\/|(\w+ ports|american|european)$)/.test(k)
	)) {
		const redefined = analyze(key, ieee).h?.other?.filter((n) => /^pgfk@.+ port\/\.@cmd$/.test(n)) ?? []
		const other = [...new Set([...(handlers[key].other ?? []), ...redefined])]
		if (other.length) handlers[key].other = other.sort()
	}
	// keys that redefine others (`logic ports=european` and `and port`): those as they are after it
	for (const [key, h] of Object.entries(handlers)) {
		const redefined = (h.other ?? []).map((n) => /^pgfk@(.+)\/\.@cmd$/.exec(n)?.[1]).filter((k) => k !== undefined)
		if (!redefined.length) continue
		const code = e.meaning(`pgfk@${key}/.@cmd`)
		if (code?.t === "macro" && toksToString(code.body).includes("#1")) continue
		const parent = key.startsWith("/tikz/circuitikz/") ? "/tikz/circuitikz" : "/tikz"
		const states: Snapshot[] = []
		e.restore(base)
		try {
			e.explore(
				() =>
					e.execToks([
						cs("pgfqkeys"),
						ch("{", 1),
						...strToks(parent),
						ch("}", 2),
						ch("{", 1),
						...strToks(key.slice(parent.length + 1)),
						ch("}", 2),
					]),
				() => states.push(e.snapshot()),
				16
			)
		} catch {
			continue
		}
		if (states.length !== 1) continue
		const restyle: Record<string, Handler> = {}
		for (const k of redefined) {
			const r = analyze(k, states[0])
			if (r.h) restyle[k] = r.h
		}
		if (Object.keys(restyle).length) h.restyle = restyle
	}
	if (slow.length) console.log(`slow keys: ${slow.join("; ")}`)
	const kinds: Record<string, ParamKind> = {}
	for (const [k, v] of Object.entries(params))
		kinds[k] =
			typeof v === "boolean" ? "flag"
			: typeof v === "string" ?
				e.domains.has(k) ?
					"choice"
				:	"string"
			: COUNTS.test(k) ? "count"
			: lengthKeys.includes(k) || k === "bipoles/length" || k === "lineWidth" ? "length"
			: "number"
	// not an option, the app sets it
	for (const k of [...OUTER, DIRECTION]) delete kinds[k]
	return { params: kinds, handlers, failed }
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const t0 = performance.now()
	const { params, handlers, failed } = analyzeOptions()
	const outDir = process.env.OUT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../out")
	mkdirSync(outDir, { recursive: true })
	const table: OptionTable & { provenance: string[] } = {
		provenance: header(ctikzVersion()).map((l) => l.replace(/^\/\/ /, "")),
		params,
		handlers,
	}
	writeFileSync(join(outDir, "options.json"), JSON.stringify(table, null, "\t"))
	const n = Object.keys(handlers).length
	const withSet = Object.values(handlers).filter((h) => h.set).length
	const withOther = Object.values(handlers).filter((h) => h.other).length
	const others = new Map<string, number>()
	for (const h of Object.values(handlers)) for (const o of h.other ?? []) others.set(o, (others.get(o) ?? 0) + 1)
	console.log(
		`changed macros: ${[...others]
			.sort((a, b) => b[1] - a[1])
			.slice(0, 25)
			.map(([k, c]) => `${k} ${c}`)
			.join(", ")}`
	)
	console.log(
		`${n} handlers (${withSet} set parameters, ${withOther} change other macros), ${Object.keys(failed).length} failed, ${(performance.now() - t0).toFixed(0)} ms`
	)
	const reasons = new Map<string, string[]>()
	for (const [k, r] of Object.entries(failed)) {
		const g = r
			.replace(/[-\d.]+/g, "#")
			.replace(/\\[A-Za-z@]+/g, "\\cs")
			.slice(0, 70)
		reasons.set(g, [...(reasons.get(g) ?? []), k])
	}
	for (const [r, list] of [...reasons].sort((a, b) => b[1].length - a[1].length).slice(0, 15))
		console.log(`  ${list.length} × ${r}: ${list.slice(0, 4).join(", ")}`)
	for (const k of [
		"/tikz/photo",
		"/tikz/tr circle",
		"/tikz/circuitikz/bodydiode",
		"/tikz/nobase",
		"/tikz/circuitikz/bipoles/length",
		"/tikz/and port",
		"/tikz/american",
		"/tikz/european",
		"/tikz/circuitikz/logic ports/european",
		"/tikz/circuitikz/resistors/zigs",
	])
		console.log(k, JSON.stringify(handlers[k] ?? failed[k]))
}
