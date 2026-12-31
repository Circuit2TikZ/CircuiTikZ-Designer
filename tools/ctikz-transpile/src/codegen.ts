import { DIRECTION, isNum, OUTER, type Expr, type Stmt, type V } from "./ir.ts"
import { INDEX } from "./pgf/shapes.ts"
import { ANCHOR_ALIASES } from "../../../src/scripts/ctikz/runtime.ts"
import type { CtikzVersion } from "./load.ts"
import { cseMulti, mergeTails, optimize, simplify } from "./opt.ts"

// TypeScript code generation from the IR. Angles are in degrees (pgfmath), so trigonometry goes
// through helpers of the runtime module.

/** the input name of the direction (degrees) in border functions */
export const ANGLE = "@angle"

const INFIX: Record<string, [string, number]> = {
	"||": ["||", 1],
	"&&": ["&&", 2],
	"==": ["===", 3],
	"!=": ["!==", 3],
	"<": ["<", 4],
	">": [">", 4],
	"<=": ["<=", 4],
	">=": [">=", 4],
	"+": ["+", 5],
	"-": ["-", 5],
	"*": ["*", 6],
	"/": ["/", 6],
	"mod": ["%", 6],
}
const BOOL_OPS = new Set(["<", ">", "<=", ">=", "==", "!=", "!", "&&", "||", "inlist", "haskey"])
const FN: Record<string, string> = {
	trunc: "Math.trunc",
	round: "m.round",
	floor: "Math.floor",
	ceil: "Math.ceil",
	abs: "Math.abs",
	sqrt: "Math.sqrt",
	pow: "Math.pow",
	max: "Math.max",
	min: "Math.min",
	sin: "m.sin",
	cos: "m.cos",
	tan: "m.tan",
	asin: "m.asin",
	acos: "m.acos",
	atan: "m.atan",
	atan2: "m.atan2",
}

function num(x: number): string {
	if (Number.isInteger(x)) return String(x)
	return String(Number(x.toPrecision(12)))
}

/** JS for a value; `prec` is the precedence of the surrounding operator. */
function js(v: V, prec = 0, asBool = false): string {
	if (isNum(v)) {
		const s = num(v)
		return v < 0 && prec > 0 ? `(${s})` : s
	}
	const e = v as Expr
	// the border direction is an argument of the border function, not a parameter
	if (e.k === "in")
		return (
			e.name === ANGLE ? "angle"
			: e.name === INDEX ? "index"
			: `p[${JSON.stringify(e.name)}]`
		)
	if (e.k === "str") return JSON.stringify(e.v)
	if (e.k === "var") return e.name
	const a = e.a
	let s: string
	let p = 7
	if (INFIX[e.op]) {
		const [o, q] = INFIX[e.op]
		const bool = e.op === "&&" || e.op === "||"
		s = `${js(a[0], q, bool)} ${o} ${js(a[1], q + 1, bool)}`
		p = q
	} else if (e.op === "neg") s = `-${js(a[0], 7)}`
	else if (e.op === "!") s = `!${js(a[0], 7, true)}`
	else if (e.op === "?:") {
		const bool = asBool && isBool(a[1]) && isBool(a[2])
		s = `${js(a[0], 1, true)} ? ${js(a[1], 1, bool)} : ${js(a[2], 1, bool)}`
		if (bool) return prec > 0 ? `(${s})` : s
		p = 0
	} else if (e.op === "inlist") s = `m.inList(String(${js(a[0])}), ${js(a[1])})`
	else if (e.op === "char") s = `String(${js(a[0], 7)}).charAt(${js(a[1])})`
	else if (e.op === "substr") s = `String(${js(a[0], 7)}).slice(${js(a[1])})`
	else if (e.op === "textheight") s = `rt.textHeight(${a.map((x) => js(x)).join(", ")})`
	else if (e.op === "adjust") s = `rt.transformAdjust(${a.map((x) => js(x)).join(", ")})`
	else if (e.op === "linescale") s = `rt.lineScale(${js(a[0])})`
	else if (e.op === "key" || e.op === "haskey") {
		s = `p[${a.map((x) => js(x, 5)).join(" + ")}]`
		if (e.op === "haskey") {
			s += " !== undefined"
			p = 3
		}
	} else if (e.op === "num") s = `Number(${js(a[0])})`
	else if (e.op === "brx" || e.op === "bry")
		s = `m.borderRect(${a.map((x) => js(x)).join(", ")}).${e.op === "brx" ? "x" : "y"}`
	else s = `${FN[e.op]}(${a.map((x) => js(x)).join(", ")})`
	if (BOOL_OPS.has(e.op) && !asBool) return `+(${s})`
	return p < prec ? `(${s})` : s
}

function isBool(v: V): boolean {
	return !isNum(v) && v.k === "op" && (BOOL_OPS.has(v.op) || (v.op === "?:" && isBool(v.a[1]) && isBool(v.a[2])))
}

function cond(v: V): string {
	if (isBool(v)) return js(v, 0, true)
	// a boolean option
	if (!isNum(v) && v.k === "in") return js(v)
	return `${js(v, 3)} !== 0`
}

function notCond(v: V): string {
	if (isBool(v) || (!isNum(v) && v.k === "in")) return `!(${cond(v)})`
	return `${js(v, 3)} === 0`
}

function stmts(list: Stmt[], ind: string, out: string[]): void {
	for (const s of list) {
		switch (s.k) {
			case "call":
				// the point of an anchor
				if (s.fn === "setResult") {
					out.push(`${ind}return { x: ${js(s.args[0] as V)}, y: ${js(s.args[1] as V)} }`)
					break
				}
				out.push(
					`${ind}rt.${s.fn}(${s.args.map((a) => (typeof a === "string" ? JSON.stringify(a) : js(a))).join(", ")})`
				)
				break
			case "query":
				out.push(`${ind}const ${s.name} = rt.${s.fn}()`)
				break
			case "let":
				out.push(`${ind}${s.const ? "const" : "let"} ${s.name} = ${js(s.v)}`)
				break
			case "set":
				out.push(`${ind}${s.name} = ${js(s.v)}`)
				break
			case "if": {
				// if (c) {} else {…}: the negated condition
				if (!s.t.length && s.f.length) {
					out.push(`${ind}if (${notCond(s.c)}) {`)
					stmts(s.f, ind + "\t", out)
					out.push(`${ind}}`)
					break
				}
				out.push(`${ind}if (${cond(s.c)}) {`)
				stmts(s.t, ind + "\t", out)
				if (s.f.length) {
					out.push(`${ind}} else {`)
					stmts(s.f, ind + "\t", out)
				}
				out.push(`${ind}}`)
				break
			}
			case "loop":
				out.push(`${ind}for (;;) {`)
				stmts(s.body, ind + "\t", out)
				out.push(`${ind}}`)
				break
			case "break":
			case "continue":
				out.push(`${ind}${s.k}`)
				break
		}
	}
}

export interface ComponentCode {
	name: string
	params: Record<string, number | string | boolean>
	/** parameters that are lengths (in pt) */
	lengthKeys?: string[]
	/** boolean parameters: the keys that switch them (for the oracle) */
	flagKeys?: Record<string, { on: string; off: string }>
	/** values of choice parameters */
	domains?: Record<string, string[]>
	draw: Stmt[]
	anchors: Map<string, Stmt[]>
	/** the shape's \anchorborder at the input ANGLE (angle anchors such as `name.-110`) */
	border?: Stmt[]
	/**
	 * numbered anchors `prefix<n>` (chip pins, gate inputs) with the number as the input INDEX;
	 * members: the ones that exist at the defaults (for the oracle)
	 */
	families?: { prefix: string; stmts: Stmt[]; members: string[] }[]
	/** options that stay at their defaults for this shape (needed at build time; see transpile) */
	fixed?: string[]
	/** per fixed option why: "build time", or the TeX error on a path that decided it */
	fixedWhy?: Record<string, string>
	/** where CircuiTikZ declares the shape: "file:line–line" (for the provenance header) */
	source?: string
	/** engine log lines of this shape (ignored commands etc.) */
	notes?: string[]
}

/** One option of a shape in the schema JSON. Lengths are in pt. */
export type OptionSchema =
	| { kind: "number"; default: number }
	| { kind: "length"; default: number }
	| { kind: "flag"; default: boolean; on: string; off: string }
	| { kind: "choice"; default: string; values: string[] }
	| { kind: "string"; default: string }

export interface ShapeSchema {
	id: string
	source?: string
	/** options that this shape does not support yet: they stay at their defaults */
	fixed?: string[]
	options: Record<string, OptionSchema>
}

/**
 * The options of each shape, for the UI: keyed by the parameter name the generated functions read
 * (the \ctikzset key below /tikz/circuitikz, or `lineWidth` for TikZ's line width).
 */
export function schema(
	components: ComponentCode[],
	version: { version: string; date: string }
): { provenance: string[]; shapes: Record<string, ShapeSchema> } {
	const out: Record<string, ShapeSchema> = {}
	for (const c of components) {
		const options: Record<string, OptionSchema> = {}
		for (const [k, v] of Object.entries(c.params)) {
			if (typeof v === "boolean") options[k] = { kind: "flag", default: v, ...c.flagKeys![k] }
			else if (typeof v === "string")
				options[k] =
					c.domains?.[k] ?
						{ kind: "choice", default: v, values: c.domains[k] }
					:	{ kind: "string", default: v }
			// the bipole length and the line width are lengths but no length keys (see transpile.ts)
			else if (c.lengthKeys?.includes(k) || k === "bipoles/length" || k === "lineWidth")
				options[k] = { kind: "length", default: v }
			// whether a number is a count is not known here: a default of 1 can be a scale
			else options[k] = { kind: "number", default: v }
		}
		out[c.name] = { id: c.name.replace(/[^A-Za-z0-9]/g, "_"), source: c.source, fixed: c.fixed, options }
	}
	// JSON has no comments: the header lines are a field
	return { provenance: header(version).map((l) => l.replace(/^\/\/ /, "")), shapes: out }
}

/**
 * The provenance header that every generated file carries: the LPPL (clause 6) asks a derived work
 * to say what it was made from, that it was changed and how, and where the original is.
 */
/**
 * The notice of every generated file, which the licenses of CircuiTikZ ask for. scripts/generateNotices.mjs reads the
 * version and the copyright lines from it.
 */
export function header(version: CtikzVersion): string[] {
	const v = version.version
	return [
		`// Generated by CircuiTikZ-Designer's transpiler (tools/ctikz-transpile) from CircuiTikZ ${v} (${version.date}).`,
		"// This is NOT the original CircuiTikZ: its TeX code was translated to TypeScript, restructured and",
		"// partially evaluated. Each shape names the CircuiTikZ file and lines it was generated from.",
		`// The original: https://ctan.org/pkg/circuitikz, https://github.com/circuitikz/circuitikz/tree/v${v}`,
		...version.copyright.map((line) => `// Copyright ${line}`),
		"// CircuiTikZ may be distributed and/or modified under the LaTeX Project Public License (1.3c) and/or the GNU",
		"// General Public License.",
		"// Report problems with this file to CircuiTikZ-Designer, not to the CircuiTikZ authors.",
		"// Do not edit: regenerate it.",
	]
}

export function generate(
	components: ComponentCode[],
	version: CtikzVersion,
	runtime = "../../../src/scripts/ctikz/runtime.ts"
): string {
	const out: string[] = [
		...header(version),
		`import type { Runtime } from "${runtime}"`,
		`import * as m from "${runtime}"`,
		"",
		"type P = Record<string, any>",
		"",
	]
	// The defaults of all options, as the package sets them (a key has one default, like in LaTeX):
	// a shape reads only its own keys. A shape whose default differs gets `<id>_defaults`.
	const defaults: Record<string, unknown> = {}
	for (const c of components) for (const [k, v] of Object.entries(c.params)) if (!(k in defaults)) defaults[k] = v
	out.push(`export const DEFAULTS: P = ${JSON.stringify(defaults)}`, "")
	const oriented = components.filter((c) => OUTER[0] in c.params || DIRECTION in c.params).map((c) => c.name)
	out.push(
		"/** The shapes whose drawing depends on the node's rotation and mirroring (the parameters `outer a` … `outer d` and `direction`) */",
		`export const ORIENTED = new Set(${JSON.stringify(oriented)})`,
		""
	)
	// c.params holds exactly the keys the shape reads. As indices into READ_KEYS, which keeps the file small.
	const readKeys = Object.keys(defaults).sort()
	const index = new Map(readKeys.map((k, i) => [k, i]))
	const reads = components.map((c) => [
		c.name,
		Object.keys(c.params)
			.map((k) => index.get(k)!)
			.sort((a, b) => a - b),
	])
	out.push(
		"/** The keys that the shapes read, e.g. `resistors/scale`: which shapes a global default changes */",
		`export const READ_KEYS: string[] = ${JSON.stringify(readKeys)}`,
		`export const READS: Record<string, number[]> = ${JSON.stringify(Object.fromEntries(reads))}`,
		""
	)
	// the functions, collected so that shareFunctions can generate alike ones once
	const fns: Fn[] = []
	for (const c of components) {
		const id = c.name.replace(/[^A-Za-z0-9]/g, "_")
		if (c.source) out.push(`// shape "${c.name}", from ${c.source}`)
		const own = Object.entries(c.params).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(defaults[k]))
		if (own.length)
			out.push(
				`export const ${id}_defaults: P = { ...DEFAULTS, ${own.map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")} }`
			)
		const draw = [`export function ${id}_draw(rt: Runtime, p: P): void {`]
		stmts(optimize(c.draw), "\t", draw)
		draw.push("}")
		fns.push({ id, kind: "draw", lines: draw })
		// expressions shared by several anchors are computed once; identical anchors share a case
		const names = [...c.anchors.keys()]
		const { consts, lists } = cseMulti(
			names.map((n) => mergeTails(simplify(c.anchors.get(n)!))),
			"a"
		)
		const bodies = new Map<string, string[]>()
		names.forEach((name, i) => {
			const lines: string[] = []
			stmts(lists[i], "\t\t\t", lines)
			const key = lines.join("\n")
			bodies.set(key, [...(bodies.get(key) ?? []), name])
		})
		const anchor = [`export function ${id}_anchor(rt: Runtime, p: P, name: string): { x: number; y: number } {`]
		// alias groups (`n` for `north`) that the shape has in full are looked up instead of listed
		const bodyOf = new Map([...bodies].flatMap(([b, ns]) => ns.map((n) => [n, b] as const)))
		for (const [group, aliases] of Object.entries(ANCHOR_ALIASES)) {
			const all = Object.entries(aliases)
			if (!all.every(([a, t]) => bodyOf.has(a) && bodyOf.get(a) === bodyOf.get(t))) continue
			for (const [b, ns] of bodies)
				bodies.set(
					b,
					ns.filter((n) => !(n in aliases))
				)
			anchor.push(`\tname = m.ANCHOR_ALIASES.${group}[name] ?? name`)
		}
		stmts(consts, "\t", anchor)
		anchor.push("\tswitch (name) {")
		for (const [body, names] of bodies) {
			for (const n of names) anchor.push(`\t\tcase ${JSON.stringify(n)}:`)
			if (body.split("\n").length === 1) anchor[anchor.length - 1] += ` ${body.trim()}`
			else anchor.push("\t\t{", body, "\t\t}")
		}
		anchor.push("\t}")
		// numbered anchors: `in 3` is the family `in <n>` at n = 3
		for (const f of c.families ?? []) {
			const re = f.prefix.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
			anchor.push(
				`\t{`,
				`\t\tconst f = /^${re}(\\d+)$/.exec(name)`,
				`\t\tif (f) {`,
				`\t\t\tconst index = Number(f[1])`
			)
			stmts(optimize(f.stmts, "b"), "\t\t\t", anchor)
			anchor.push(`\t\t}`, `\t}`)
		}
		// a number is an angle anchor: like PGF, the border point at the truncated angle
		if (c.border)
			anchor.push(`\tif (/^[-+]?[\\d.]+$/.test(name)) return ${id}_border(rt, p, Math.trunc(Number(name)))`)
		anchor.push("\tthrow new Error(`unknown anchor ${name}`)")
		anchor.push("}")
		fns.push({ id, kind: "anchor", lines: anchor })
		if (c.border) {
			const border = [
				`export function ${id}_border(rt: Runtime, p: P, angle: number): { x: number; y: number } {`,
			]
			stmts(optimize(c.border), "\t", border)
			border.push("}")
			fns.push({ id, kind: "border", lines: border })
		}
	}
	out.push(...shareFunctions(fns))
	return out.join("\n")
}

/** a generated function: `export function <id>_<kind>(…) {`, its body, `}` */
interface Fn {
	id: string
	kind: string
	lines: string[]
}

/**
 * Functions of several shapes that differ only in the parameter keys they read (nfet and pfet read
 * `tripoles/nfet/width` and `tripoles/pfet/width`) are generated once, `shared_<first id>_<kind>`,
 * with the keys as an array `K` and the shape's own functions it calls (`<id>_border`) as
 * arguments. Each shape keeps its exported function, which passes its keys.
 */
function shareFunctions(fns: Fn[]): string[] {
	interface Member {
		id: string
		keys: string[]
		calls: string[]
		header: string
	}
	const groups = new Map<string, { kind: string; body: string; members: Member[] }>()
	for (const f of fns) {
		const keys: string[] = []
		const calls: string[] = []
		const body = f.lines
			.slice(1)
			.join("\n")
			.replace(new RegExp(`\\b${f.id}_(\\w+)\\(`, "g"), (_, fn: string) => {
				if (!calls.includes(fn)) calls.push(fn)
				return `$${fn}(`
			})
			.replace(/\bp\[("(?:[^"\\]|\\.)*")\]/g, (_, k: string) => {
				let i = keys.indexOf(k)
				if (i < 0) i = keys.push(k) - 1
				return `p[K[${i}]]`
			})
		// `(rt: Runtime, p: P): void {`
		const header = f.lines[0].slice(`export function ${f.id}_${f.kind}`.length)
		const skeleton = `${f.kind}${header}${calls.join(",")}\n${body}`
		const g = groups.get(skeleton) ?? { kind: f.kind, body, members: [] }
		g.members.push({ id: f.id, keys, calls, header })
		groups.set(skeleton, g)
	}
	const shared = new Set<string>()
	const out: string[] = []
	for (const { kind, body, members } of groups.values()) {
		if (members.length === 1) continue
		const { header, calls } = members[0]
		const name = `shared_${members[0].id}_${kind}`
		const fnParams = calls.map((c) => `$${c}: (...a: any[]) => any, `).join("")
		out.push(`// ${kind} of ${members.map((x) => x.id).join(", ")}`)
		out.push(`function ${name}(K: readonly string[], ${fnParams}${header.slice(1)}`, body, "")
		// the parameter names of the header: `(rt: Runtime, p: P, name: string)` -> rt, p, name
		const args = /^\(([^)]*)\)/
			.exec(header)![1]
			.split(",")
			.map((a) => a.split(":")[0].trim())
		for (const x of members) {
			const fn = `${x.id}_${kind}`
			shared.add(fn)
			const callArgs = [`${fn}_K`, ...x.calls.map((c) => `${x.id}_${c}`), ...args].join(", ")
			out.push(`const ${fn}_K = [${x.keys.join(", ")}] as const`)
			out.push(`export function ${fn}${header}`, `\treturn ${name}(${callArgs})`, "}")
		}
		out.push("")
	}
	const rest: string[] = []
	for (const f of fns) if (!shared.has(`${f.id}_${f.kind}`)) rest.push(...f.lines, "")
	return [...rest, ...out]
}
