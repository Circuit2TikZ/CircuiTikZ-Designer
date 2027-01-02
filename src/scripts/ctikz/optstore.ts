// Option store of the runtime (hand-written): applies a TikZ option list such as
// `photo, tr circle, circuitikz/tripoles/npn/width=1` to a shape's parameters, with the handler
// table that options.ts generates. Keys are resolved like pgfkeys: relative to /tikz (node
// options) or /tikz/circuitikz (\ctikzset).

/** A "count" is a whole number, mostly of things that are drawn in a loop, e.g. `multipoles/dipchip/num pins` */
export type ParamKind = "number" | "count" | "length" | "flag" | "choice" | "string"

/**
 * A computed value (`capacitors/width` sets `piezoelectric/width` to 2·#1): an expression of the
 * key's value (input "@value") and the parameters, in the transpiler's IR form (ir.ts Expr).
 */
export type ValueExpr =
	number | { k: "in"; name: string } | { k: "str"; v: string } | { k: "op"; op: string; a: ValueExpr[] }

/** a handler of the generated table (see Handler in options.ts) */
export interface OptionHandler {
	set?: Record<string, string | boolean | { expr: ValueExpr }>
	/** keys whose code this key redefines (`logic ports=european` and `and port`), as they are then */
	restyle?: Record<string, OptionHandler>
	length?: true
	choice?: true
	flag?: string
	/** shapes that the option declares again (by name) and the generated shapes to draw instead */
	shapes?: Record<string, string>
	tikz?: string[]
	/** a path style: the shape on the path */
	path?: string
	/** the value is a list of keys below this path, e.g. `muxdemux def={NL=2, NR=1}` */
	list?: string
	other?: string[]
}

export interface OptionTable {
	/** every parameter and its kind */
	params: Record<string, ParamKind>
	handlers: Record<string, OptionHandler>
}

/** Parameters without a default, which the generated code reads by a computed name: the labels of multiplexer pins */
export const OPEN_KEY = /^multipoles\/muxdemux\/label\/[A-Za-z]+\d*$/

/** Larger counts, e.g. from a broken file, would only freeze the app: it draws them in a loop */
export const MAX_COUNT = 1000

/** Whether a count can be drawn: a whole number that isn't negative or huge */
export function isCount(value: unknown): boolean {
	const text = String(value).trim()
	return /^\+?\d+$/.test(text) && Number(text) <= MAX_COUNT
}

/**
 * The largest number in LaTeX: 16384 pt are too large for a length. Larger ones, e.g. from a broken file, would only
 * freeze the app: some shapes draw as many parts, like `resistors/zigs`, or parts of a fixed size up to a width.
 */
const MAX_NUMBER = 16383

/** Whether a parameter with a number, or with a length in pt, is too large to be drawn */
export const isTooLarge = (kind: ParamKind | undefined, value: number): boolean =>
	(kind === "number" || kind === "length") && Math.abs(value) > MAX_NUMBER

/** The shape that a style like `not port/.style={shape=european not port}` stands for */
export function styledShape(handler?: OptionHandler): string | undefined {
	return handler?.tikz?.find((key) => key.startsWith("/tikz/shape="))?.slice("/tikz/shape=".length)
}

/** TeX units in pt */
export const UNIT_PT: Record<string, number> = {
	pt: 1,
	cm: 72.27 / 2.54,
	mm: 72.27 / 25.4,
	in: 72.27,
	bp: 72.27 / 72,
	em: 10,
	ex: 4.30554,
}

/** A TeX length (`1cm`, `2.5 pt`) in pt. */
export function toPt(s: string): number {
	const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*(pt|cm|mm|in|bp|em|ex)\s*$/.exec(s)
	if (!m) throw new Error(`not a length: ${s}`)
	return Number(m[1]) * UNIT_PT[m[2]]
}

/** Split a key list at top-level commas into [key, value?] pairs (outer braces removed). */
export function splitOptions(s: string): [string, string | undefined][] {
	const items: string[] = []
	let depth = 0,
		cur = ""
	// an escaped brace isn't one
	for (const c of s.match(/\\.|[^\\]|\\$/gs) ?? []) {
		if (c === "{") depth++
		else if (c === "}") depth--
		if (c === "," && depth === 0) {
			items.push(cur)
			cur = ""
		} else cur += c
	}
	items.push(cur)
	const unbrace = (v: string) => (/^\{.*\}$/s.test(v) ? v.slice(1, -1) : v)
	const out: [string, string | undefined][] = []
	for (const item of items) {
		const t = item.trim()
		if (!t) continue
		let depth2 = 0,
			eq = -1
		for (let i = 0; i < t.length && eq < 0; i++) {
			if (t[i] === "{") depth2++
			else if (t[i] === "}") depth2--
			else if (t[i] === "=" && depth2 === 0) eq = i
		}
		if (eq < 0) out.push([t.replace(/\s+/g, " "), undefined])
		else out.push([t.slice(0, eq).trim().replace(/\s+/g, " "), unbrace(t.slice(eq + 1).trim())])
	}
	return out
}

/** The value of a computed value; `value` is the key's value (text, or a number in pt). */
export function evalExpr(x: ValueExpr, value: string, p: Record<string, unknown>): number | string {
	if (typeof x === "number") return x
	if (x.k === "str") return x.v
	if (x.k === "in") {
		const v = x.name === "@value" ? value : p[x.name]
		if (v === undefined) throw new Error(`computed value: no parameter ${x.name}`)
		return typeof v === "string" && /^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/.test(v) ? Number(v) : (v as number | string)
	}
	const a = x.a.map((y) => evalExpr(y, value, p))
	const [u, w, z] = a as [number, number, number]
	switch (x.op) {
		case "+":
			return u + w
		case "-":
			return u - w
		case "*":
			return u * w
		case "/":
			return u / w
		case "neg":
			return -u
		// as \ifx compares tokens: 3 and "3" are the same
		case "==":
			return +(String(a[0]) === String(a[1]))
		case "!=":
			return +(String(a[0]) !== String(a[1]))
		case "<":
			return +(u < w)
		case ">":
			return +(u > w)
		case "?:":
			return u ? w : z
	}
	throw new Error(`computed value: operation ${x.op}`)
}

export interface ApplyResult {
	/** keys that no handler or parameter knows, or whose value can't be used (`scale=abc`) */
	unknown: string[]
	/** keys that act on TikZ state or on fixed macros, which the generated shapes don't model */
	ignored: string[]
	/** shapes that were declared again, see OptionHandler.shapes, and those of redefined styles like `not port` */
	shapes: Record<string, string>
}

/**
 * Apply an option list to the parameters `p` (changed in place). `path` is the default path:
 * "/tikz" for node options, "/tikz/circuitikz" for \ctikzset.
 */
export function applyOptions(
	p: Record<string, unknown>,
	options: string,
	table: OptionTable,
	path = "/tikz"
): ApplyResult {
	const res: ApplyResult = { unknown: [], ignored: [], shapes: {} }
	// handlers redefined by keys earlier in the list (restyle)
	const over = new Map<string, OptionHandler>()
	const inLimits = (param: string, number: number): number => {
		if (isTooLarge(table.params[param], number)) throw new Error(`${param}: too large: ${number}`)
		return number
	}
	const convert = (param: string, v: string | boolean): unknown => {
		if (typeof v === "boolean") return v
		switch (table.params[param]) {
			case "number":
				if (!/^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/.test(v)) throw new Error(`${param}: not a number: ${v}`)
				return inLimits(param, Number(v))
			case "count":
				if (!isCount(v)) throw new Error(`${param}: not a count: ${v}`)
				return Number(v)
			case "length":
				return inLimits(param, /^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/.test(v) ? Number(v) : toPt(v))
			case "flag":
				return v !== "false"
			default:
				return v
		}
	}
	const apply = (full: string, value: string | undefined): void => {
		const h = over.get(full) ?? table.handlers[full]
		if (h) {
			if (h.choice) {
				if (value === undefined) throw new Error(`${full} needs a value`)
				return apply(`${full}/${value}`, undefined)
			}
			if (h.list !== undefined) {
				for (const [key, v] of splitOptions(value ?? ""))
					tryApply(key.startsWith("/") ? key : `${h.list}/${key}`, v)
				return
			}
			if (h.flag) {
				p[h.flag] = value !== "false"
				return
			}
			const v =
				value === undefined ? ""
				: h.length ? String(toPt(value))
				: value
			const set = Object.entries(h.set ?? {})
			// Computed values read the parameters as they were before this key. Copied only for them: there are over 1000.
			const before = set.some(([, t]) => typeof t === "object") ? { ...p } : p
			for (const [param, t] of set)
				p[param] =
					typeof t === "object" ?
						evalExpr(t.expr, v, before)
					:	convert(param, typeof t === "boolean" ? t : t.replaceAll("#1", () => v))
			Object.assign(res.shapes, h.shapes)
			for (const [k, r] of Object.entries(h.restyle ?? {})) {
				over.set(k, r)
				const shape = styledShape(r)
				if (shape) res.shapes[k.replace(/^\/tikz\//, "")] = shape
			}
			// a redefined key (pgfk@<key>/.@cmd) that `restyle` models is not ignored
			const other = (h.other ?? []).filter((m) => !(m.replace(/^pgfk@(.*)\/\.@cmd$/, "$1") in (h.restyle ?? {})))
			if (h.tikz || other.length) res.ignored.push(full)
			return
		}
		// a value key: /tikz/circuitikz/<param>
		const param = full.startsWith("/tikz/circuitikz/") ? full.slice("/tikz/circuitikz/".length) : undefined
		if (param !== undefined && (param in table.params || OPEN_KEY.test(param)) && value !== undefined) {
			p[param] = convert(param, value)
			return
		}
		// \pgfkeys{/tikz/circuitikz/.search also=/tikz}
		const tikz = full.replace(/^\/tikz\/circuitikz\//, "/tikz/")
		if (tikz !== full && table.handlers[tikz]) return apply(tikz, value)
		res.unknown.push(full)
	}
	const tryApply = (full: string, value: string | undefined) => {
		try {
			apply(full, value)
		} catch {
			res.unknown.push(full)
		}
	}
	for (const [key, value] of splitOptions(options)) tryApply(key.startsWith("/") ? key : `${path}/${key}`, value)
	return res
}

/**
 * The fill color of a component (`fill=<color>` on a node) as parameters, changed in place: it wins
 * over the class fills (`transistors/fill`) and over the other fills that ask for the node's color
 * first (\tikz@fillcolor in CircuiTikZ's code).
 */
export function setComponentFill(p: Record<string, unknown>, color: string): void {
	for (const k of Object.keys(p))
		if (/^[^/]+\/fill$/.test(k) || /^tripoles\/\w+\/depletion color$/.test(k) || k === "open poles fill")
			p[k] = color
}
