import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Runtime, type Op, type TextMetrics, type TextOp } from "../../../src/scripts/ctikz/runtime.ts"
import { textMatrix } from "../../../src/scripts/ctikz/texts.ts"
import { toRgb } from "../../../src/scripts/ctikz/color.ts"
import { CTIKZ_DIR } from "./source.ts"
import { DIRECTION, MACRO_PARAMS, OUTER } from "./ir.ts"
import { typeset } from "./typeset.ts"

// The oracle: draws the same shapes with real LaTeX, with PGF's system layer redefined to write
// every path operation to a trace file, and compares the trace with the generated code.

const here = dirname(fileURLToPath(import.meta.url))

type Value = number | string | boolean

export interface Case {
	/** TikZ code instead of a node with the shape */
	code?: string
	shape: string
	params: Record<string, Value>
	/** default values (boolean options are only switched when they differ) */
	defaults?: Record<string, Value>
	/** boolean options: the \pgfkeys that switch them on and off, and the \newif flag */
	flagKeys?: Record<string, { on: string; off: string; flag?: string }>
	anchors?: string[]
	/** keys whose values are lengths in pt */
	lengthKeys?: string[]
	/** TikZ options of the node (option handler tests) */
	options?: string
}

export interface Trace {
	ops: Op[]
	anchors: Map<string, { x: number; y: number }>
	/** a LaTeX error in this case (the option combination is not valid in CircuiTikZ) */
	error?: string
	/** LaTeX reached the case */
	seen?: boolean
}

const PREAMBLE = String.raw`\documentclass{article}
\usepackage{circuitikz}
\makeatletter
\newwrite\ctz@trace
\immediate\openout\ctz@trace=\jobname.trace
\def\ctz@w#1{\immediate\write\ctz@trace{#1}}
\AtBeginDocument{%
  \def\pgfsys@moveto#1#2{\ctz@w{M #1 #2}}%
  \def\pgfsys@lineto#1#2{\ctz@w{L #1 #2}}%
  \def\pgfsys@curveto#1#2#3#4#5#6{\ctz@w{C #1 #2 #3 #4 #5 #6}}%
  \def\pgfsys@rect#1#2#3#4{\ctz@w{R #1 #2 #3 #4}}%
  \def\pgfsys@closepath{\ctz@w{Z}}%
  \def\pgfsys@stroke{\ctz@w{use stroke \ifpgfsys@eorule eo\fi}}%
  \def\pgfsys@fill{\ctz@w{use fill \ifpgfsys@eorule eo\fi}}%
  \def\pgfsys@fillstroke{\ctz@w{use fill,stroke \ifpgfsys@eorule eo\fi}}%
  \def\pgfsys@discardpath{\ctz@w{use discard}}%
  \def\pgfsys@clipnext{\ctz@w{clipnext \ifpgfsys@eorule eo\fi}}%
  \def\pgfsys@setlinewidth#1{\ctz@w{W #1}}%
  \def\pgfsys@transformcm#1#2#3#4#5#6{\ctz@w{T #1 #2 #3 #4 \the\dimexpr#5\relax\space\the\dimexpr#6\relax}}%
  % no arrow tip caching: a cached tip is replayed as recorded low-level output, past these hooks
  \def\pgf@truetext{no caching}%
  \def\pgfsys@beginscope{\ctz@w{q}}%
  \def\pgfsys@endscope{\ctz@w{Q}}%
  \def\pgfsys@buttcap{\ctz@w{cap butt}}%
  \def\pgfsys@roundcap{\ctz@w{cap round}}%
  \def\pgfsys@rectcap{\ctz@w{cap rect}}%
  \def\pgfsys@miterjoin{\ctz@w{join miter}}%
  \def\pgfsys@roundjoin{\ctz@w{join round}}%
  \def\pgfsys@beveljoin{\ctz@w{join bevel}}%
  \def\pgfsys@setmiterlimit#1{\ctz@w{miter #1}}%
  \def\pgfsys@setdash#1#2{\ctz@w{dash \the\dimexpr#2\relax\space #1}}%
  \def\pgfsys@stroke@opacity#1{\ctz@w{opacity stroke #1}}%
  \def\pgfsys@fill@opacity#1{\ctz@w{opacity fill #1}}%
  \def\ctz@color#1#2{% model, number of components: one line "color <stroke|fill> <model> <values>"
    \expandafter\ctz@color@\csname pgfsys@color@#1@stroke\endcsname{stroke #1}{#2}%
    \expandafter\ctz@color@\csname pgfsys@color@#1@fill\endcsname{fill #1}{#2}%
    \expandafter\ctz@color@\csname pgfsys@color@#1\endcsname{both #1}{#2}}%
  \def\ctz@color@#1#2#3{%
    \ifcase#3\or\def#1##1{\ctz@w{color #2 ##1}}\or\or\def#1##1##2##3{\ctz@w{color #2 ##1 ##2 ##3}}%
    \or\def#1##1##2##3##4{\ctz@w{color #2 ##1 ##2 ##3 ##4}}\fi}%
  % TikZ sets the color inside the node's (empty) text box: a scope, as it ends with the box
  \def\pgfsys@begin@text{\ctz@w{q}}%
  \def\pgfsys@end@text{\ctz@w{Q}}%
  % a text: the transformation of its box's baseline start, and its size (its glyphs are not traced)
  \def\pgfqboxsynced#1{%
    \ctz@w{text \pgf@pt@aa\space\pgf@pt@ab\space\pgf@pt@ba\space\pgf@pt@bb\space
      \the\pgf@pt@x\space\the\pgf@pt@y\space\the\wd#1\space\the\ht#1\space\the\dp#1}}%
  % \color (powershape): pdfTeX's color operators, e.g. "1 0 0 rg 1 0 0 RG"
  \let\ctz@set@color\set@color
  \def\set@color{\ctz@w{pdfcolor \current@color}\ctz@set@color}%
  \ctz@color{gray}{1}\ctz@color{rgb}{3}\ctz@color{cmy}{3}\ctz@color{cmyk}{4}%
}
\makeatother
\begin{document}
`

// integers without decimals: counts such as `num pins` go to \ifnum
const fmt = (x: Value) =>
	typeof x === "number" ?
		Number.isInteger(x) ?
			String(x)
		:	x.toFixed(6)
	:	String(x)

function caseTex(c: Case, i: number): string {
	const keys: string[] = []
	const switches: string[] = []
	const flags: string[] = []
	const macros = new Map(Object.entries(MACRO_PARAMS).map(([macro, { name }]) => [name, macro]))
	for (const [k, v] of Object.entries(c.params)) {
		if (k === "lineWidth" || k === "bipoles/length" || OUTER.includes(k) || k === DIRECTION) continue
		const fk = c.flagKeys?.[k]
		if (fk) {
			// the flag itself where known: the keys may switch other flags too (component text/down)
			// and always, since a value key can switch a flag (`color=red`)
			if (fk.flag) flags.push(`\\csname ${fk.flag}${v ? "true" : "false"}\\endcsname`)
			else if (v !== c.defaults?.[k]) switches.push(v ? fk.on : fk.off)
		} else if (macros.has(k)) flags.push(`\\expandafter\\def\\csname ${macros.get(k)}\\endcsname{${v}}`)
		else if (typeof v === "string") keys.push(`${k}={${v}}`)
		else keys.push(`${k}=${fmt(v)}${c.lengthKeys?.includes(k) ? "pt" : ""}`)
	}
	if (c.params["bipoles/length"] !== undefined) keys.push(`bipoles/length=${fmt(c.params["bipoles/length"])}pt`)
	if (switches.length) keys.unshift(...switches.map((s) => (s.startsWith("/") ? s : `/tikz/circuitikz/${s}`)))
	return [
		`\\makeatletter\\ctz@w{BEGIN ${i}}\\makeatother`,
		"\\begingroup",
		`\\pgfkeys{/tikz/circuitikz/.cd, ${keys.join(", ")}}`,
		...(flags.length ? [`\\makeatletter${flags.join("")}\\makeatother`] : []),
		...(c.params[DIRECTION] !== undefined ?
			[`\\makeatletter\\def\\pgf@circ@direction{${c.params[DIRECTION]}.0}\\makeatother`]
		:	[]),
		// as in the app's export
		`\\begin{tikzpicture}[transform shape, line width=${fmt(c.params.lineWidth ?? 0.4)}pt]`,
		c.code ?? `\\node[shape=${c.shape}${c.options ? `, ${c.options}` : ""}] (n) at (0,0) {};`,
		...(c.anchors ?? []).map(
			(a) =>
				`\\makeatletter\\pgfpointanchor{n}{${a}}\\ctz@w{A \\the\\pgf@x\\space\\the\\pgf@y\\space ${a}}\\makeatother`
		),
		"\\end{tikzpicture}",
		"\\endgroup",
		"",
	].join("\n")
}

/** Run LaTeX on all cases; returns one trace per case. */
export function runOracle(cases: Case[]): Trace[] {
	// OUT_DIR lets two runs work side by side
	const dir = join(process.env.OUT_DIR ?? join(here, "../out"), "oracle")
	mkdirSync(dir, { recursive: true })
	const parts = cases.map(caseTex)
	// the first line of each case in oracle.tex, to assign LaTeX errors (l.<line>) to cases
	const starts: number[] = []
	let line = PREAMBLE.split("\n").length
	for (const part of parts) {
		starts.push(line)
		line += part.split("\n").length
	}
	writeFileSync(join(dir, "oracle.tex"), PREAMBLE + parts.join("\n") + "\n\\end{document}\n")
	// no -halt-on-error: an invalid option combination fails only its own case
	try {
		execFileSync("pdflatex", ["-interaction=nonstopmode", "oracle.tex"], {
			cwd: dir,
			env: { ...process.env, TEXINPUTS: `${CTIKZ_DIR}//:` },
			stdio: "pipe",
		})
	} catch {
		// errors are read from the log below
	}
	const traces = parseTrace(readFileSync(join(dir, "oracle.trace"), "utf8"), cases.length)
	const log = readFileSync(join(dir, "oracle.log"), "latin1").split("\n")
	let msg: string | undefined
	for (const l of log) {
		if (l.startsWith("! ")) msg ??= l.slice(2)
		const m = msg && /^l\.(\d+)/.exec(l)
		if (m) {
			const n = Number(m[1])
			let i = starts.length - 1
			while (i > 0 && starts[i] > n) i--
			if (n >= starts[0]) traces[i].error ??= msg
			msg = undefined
		}
	}
	// TeX stopped early (100 errors, fatal error): the cases it didn't reach
	traces.forEach((t, i) => {
		if (!t.seen) t.error ??= "LaTeX stopped before this case"
	})
	return traces
}

/** Color values as "r,g,b", converted like xcolor does. */
function rgbOf(model: string, v: number[]): string {
	if (model === "gray") return [v[0], v[0], v[0]].join()
	if (model === "rgb") return v.join()
	return v
		.slice(0, 3)
		.map((x) => 1 - Math.min(1, x + (v[3] ?? 0)))
		.join()
}

function parseTrace(text: string, n: number): Trace[] {
	const traces: Trace[] = Array.from({ length: n }, () => ({ ops: [], anchors: new Map() }))
	let cur: Op[] | undefined
	let trace: Trace | undefined
	let path: Op[] = []
	let clip = false
	let clipEvenodd = false
	// cm: the low-level transformation (\pgfsys@transformcm, e.g. for arrow tips), applied here
	const initial = () => ({
		lw: 0.4,
		cap: "butt",
		join: "miter",
		stroke: "0,0,0",
		fill: "0,0,0",
		strokeOpacity: 1,
		fillOpacity: 1,
		dash: [] as number[],
		dashPhase: 0,
		miter: 10,
		clip: [] as number[],
		cm: [1, 0, 0, 1, 0, 0],
	})
	let gs = initial()
	const stack: (typeof gs)[] = []
	const pt = (s: string) => parseFloat(s.replace("pt", ""))
	const tr = (p: number[]): number[] => {
		const [a, b, c, d, e, f] = gs.cm
		const out: number[] = []
		for (let i = 0; i < p.length; i += 2) out.push(a * p[i] + c * p[i + 1] + e, b * p[i] + d * p[i + 1] + f)
		return out
	}
	for (const line of text.split("\n")) {
		const [w, ...a] = line.trim().split(/\s+/)
		if (!w) continue
		if (w === "BEGIN") {
			trace = traces[Number(a[0])]
			trace.seen = true
			cur = trace.ops
			gs = initial()
			path = []
			continue
		}
		if (!cur) continue
		switch (w) {
			case "A":
				trace!.anchors.set(a.slice(2).join(" "), { x: pt(a[0]), y: pt(a[1]) })
				break
			case "M":
			case "L":
				path.push({ op: w, p: tr(a.map(pt)) })
				break
			case "C":
				path.push({ op: "C", p: tr(a.map(pt)) })
				break
			case "R": {
				const [x, y, ww, h] = a.map(pt)
				path.push(
					{ op: "M", p: tr([x, y]) },
					{ op: "L", p: tr([x + ww, y]) },
					{ op: "L", p: tr([x + ww, y + h]) }
				)
				path.push({ op: "L", p: tr([x, y + h]) }, { op: "Z" })
				break
			}
			case "T": {
				// new = T applied first, then the current cm
				const [a2, b2, c2, d2, e2, f2] = a.map(pt)
				const [a1, b1, c1, d1, e1, f1] = gs.cm
				gs.cm = [
					a1 * a2 + c1 * b2,
					b1 * a2 + d1 * b2,
					a1 * c2 + c1 * d2,
					b1 * c2 + d1 * d2,
					a1 * e2 + c1 * f2 + e1,
					b1 * e2 + d1 * f2 + f1,
				]
				break
			}
			case "Z":
				path.push({ op: "Z" })
				break
			case "clipnext":
				clip = true
				clipEvenodd = a[0] === "eo"
				break
			// without empty boxes, like the node's own text
			case "text": {
				const [w, h, d] = a.slice(6).map(pt)
				if (w || h || d)
					cur.push({
						op: "text",
						text: "",
						h: "left",
						v: "base",
						m: a.slice(0, 6).map(pt),
						fill: gs.fill,
						fillOpacity: gs.fillOpacity,
						clip: [...gs.clip],
						size: { w, h, d },
					} as TracedText)
				break
			}
			case "use": {
				const modes = a[0].split(",").filter((m) => m !== "discard")
				const evenodd = clip ? clipEvenodd : a[1] === "eo"
				if (clip) modes.push("clip")
				if (modes.length && path.length) {
					const { cm: _, ...style } = gs
					cur.push(...path, { op: "use", mode: modes.sort().join(","), ...style, evenodd })
					if (clip) gs.clip = [...gs.clip, cur.length - 1]
				}
				clip = false
				path = []
				break
			}
			case "W":
				gs.lw = pt(a[0])
				break
			case "miter":
				gs.miter = Number(a[0])
				break
			case "dash":
				gs.dashPhase = pt(a[0])
				gs.dash = a.slice(1).join("").split(",").filter(Boolean).map(pt)
				break
			case "opacity":
				gs[a[0] === "fill" ? "fillOpacity" : "strokeOpacity"] = Number(a[1])
				break
			case "pdfcolor": {
				// gray (g), rgb (rg) or cmyk (k) for filling, the same again for stroking
				const n = a.findIndex((x) => /^(g|rg|k)$/.test(x))
				if (n > 0)
					gs.stroke = gs.fill = rgbOf({ g: "gray", rg: "rgb", k: "cmyk" }[a[n]]!, a.slice(0, n).map(Number))
				break
			}
			case "color": {
				const v = a.slice(2).map(Number)
				const rgb = rgbOf(a[1], v)
				if (a[0] !== "fill") gs.stroke = rgb
				if (a[0] !== "stroke") gs.fill = rgb
				break
			}
			case "cap":
				gs.cap = a[0]
				break
			case "join":
				gs.join = a[0]
				break
			case "q":
				stack.push({ ...gs, cm: [...gs.cm] })
				break
			case "Q":
				gs = stack.pop() ?? gs
				break
		}
	}
	return traces
}

/** Compare two traces; returns a description of the first difference, or undefined. */
export function compare(a: Op[], b: Op[], tol = 0.01): string | undefined {
	if (a.length !== b.length) return `${a.length} vs ${b.length} operations`
	for (let i = 0; i < a.length; i++) {
		const x = a[i],
			y = b[i]
		if (x.op !== y.op) return `op ${i}: ${x.op} vs ${y.op}`
		if ("p" in x && "p" in y) {
			for (let j = 0; j < x.p.length; j++)
				if (Math.abs(x.p[j] - y.p[j]) > tol) return `op ${i} (${x.op}) coord ${j}: ${x.p[j]} vs ${y.p[j]}`
		}
		if (x.op === "text" && y.op === "text") {
			const diff = compareText(x as TracedText, y, tol)
			if (diff) return `op ${i}: ${diff}`
		}
		if (x.op === "use" && y.op === "use") {
			if (x.mode !== y.mode) return `op ${i}: mode ${x.mode} vs ${y.mode}`
			if (Math.abs(x.lw - y.lw) > tol) return `op ${i}: line width ${x.lw} vs ${y.lw}`
			if (x.cap !== y.cap || x.join !== y.join)
				return `op ${i}: cap/join ${x.cap}/${x.join} vs ${y.cap}/${y.join}`
			const style = compareStyle(x, y, tol)
			if (style) return `op ${i}: ${style}`
		}
	}
	return undefined
}

/** Each path with sorted points: mirrored arrow tips and rotated rectangles run the other way round */
export function unordered(ops: Op[]): Op[] {
	const out: Op[] = []
	let points = new Map<string, number[]>()
	for (const o of ops) {
		if ("p" in o)
			for (let i = 0; i < o.p.length; i += 2) {
				const p = [o.p[i], o.p[i + 1]]
				points.set(p.map((v) => Math.round(v * 5) + 0).join(), p)
			}
		else if (o.op === "use") {
			const sorted = [...points.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, p]) => p)
			out.push({ op: "M", p: sorted.flat() }, o)
			points = new Map()
		}
	}
	return out
}

/** A text in LaTeX's trace: the size of its box instead of its code */
type TracedText = TextOp & { size: TextMetrics }

/** Position (the corners of the box, with the generated text's alignment), color and clips of a text */
function compareText(a: TracedText, b: TextOp, tol: number): string | undefined {
	const p = textMatrix({ ...b }, a.size)
	const q = textMatrix(a, a.size)
	const { w, h, d } = a.size
	const at = (m: number[], x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
	for (const [x, y] of [
		[0, d],
		[w, d],
		[0, -h],
	]) {
		const [u, v] = [at(q, x, y), at(p, x, y)]
		if (Math.hypot(u[0] - v[0], u[1] - v[1]) > tol) return `text at ${u} vs ${v} (${b.text})`
	}
	const x = a.fill.split(",").map(Number)
	const y = toRgb(b.fill, [0, 0, 0])
	if (x.some((v, i) => Math.abs(v - y[i]) > 0.001)) return `text color ${x} vs ${y} (${b.fill})`
	if (a.clip.join() !== b.clip.join()) return `text clips ${a.clip} vs ${b.clip}`
	return undefined
}

type Use = Extract<Op, { op: "use" }>

/** The style of a path use, as far as its mode needs it; `a` has the traced colors (r,g,b). */
function compareStyle(a: Use, b: Use, tol: number): string | undefined {
	const modes = a.mode.split(",")
	const color = (k: "stroke" | "fill") => {
		const x = a[k].split(",").map(Number),
			y = toRgb(b[k], [0, 0, 0])
		// xcolor calculates with five decimals
		return x.some((v, i) => Math.abs(v - y[i]) > 0.001) ? `${k} color ${x} vs ${y} (${b[k]})` : undefined
	}
	if (modes.includes("stroke")) {
		const c = color("stroke")
		if (c) return c
		if (Math.abs(a.strokeOpacity - b.strokeOpacity) > 0.001)
			return `stroke opacity ${a.strokeOpacity} vs ${b.strokeOpacity}`
		if (a.dash.length !== b.dash.length || a.dash.some((v, i) => Math.abs(v - b.dash[i]) > tol))
			return `dash ${a.dash} vs ${b.dash}`
		if (a.dash.length && Math.abs(a.dashPhase - b.dashPhase) > tol)
			return `dash phase ${a.dashPhase} vs ${b.dashPhase}`
		if (a.join === "miter" && a.miter !== b.miter) return `miter limit ${a.miter} vs ${b.miter}`
	}
	if (modes.includes("fill")) {
		const c = color("fill")
		if (c) return c
		if (Math.abs(a.fillOpacity - b.fillOpacity) > 0.001) return `fill opacity ${a.fillOpacity} vs ${b.fillOpacity}`
	}
	if ((modes.includes("fill") || modes.includes("clip")) && a.evenodd !== b.evenodd)
		return `even-odd rule ${a.evenodd} vs ${b.evenodd}`
	if (a.clip.join() !== b.clip.join()) return `clips ${a.clip} vs ${b.clip}`
	return undefined
}

/** From the node's coordinates to the canvas, as LaTeX traces them */
function turn(o: Op, outer: number[]): void {
	const points = "p" in o ? o.p : undefined
	if (points)
		for (let i = 0; i < points.length; i += 2)
			[points[i], points[i + 1]] = turnPoint(outer, points[i], points[i + 1])
	if (o.op === "text") {
		const [a, b, c, d, x, y] = o.m
		o.m = [...turnPoint(outer, a, b), ...turnPoint(outer, c, d), ...turnPoint(outer, x, y)]
	}
}
export function turnPoint([a, b, c, d]: number[], x: number, y: number): [number, number] {
	return [a * x + c * y, b * x + d * y]
}

/** Sizes of the texts that a drawing depends on, typeset when they are needed */
const sizes = new Map<string, TextMetrics>()
function textSize(text: string): TextMetrics {
	let size = sizes.get(text)
	if (!size) sizes.set(text, (size = typeset([text])[text]))
	return size
}

/**
 * @param scale the size of the node, if the runtime applies it (as in the app). It is also part of the outer
 *   transformation in `params`.
 */
export function runGenerated(
	draw: (rt: Runtime, p: Record<string, Value>) => void,
	params: Record<string, Value>,
	scale: [number, number] = [1, 1]
): Op[] {
	const rt = new Runtime(typeof params.lineWidth === "number" ? params.lineWidth : 0.4, ...scale)
	rt.keepBlankTexts = true
	rt.metrics = (text) => textSize(text)
	const outer = OUTER.map((k) => params[k] as number)
	const turned = outer[0] !== undefined && outer.join() !== "1,0,0,1"
	rt.transformed = turned
	draw(rt, params)
	const rest = outer.map((v, i) => v / scale[i < 2 ? 0 : 1])
	if (turned) for (const o of rt.ops) turn(o, rest)
	// `color=<color>` (CircuiTikZ's key) also sets the color that `.` stands for in fills
	if (typeof params.color === "string" && params.color !== "black")
		for (const o of rt.ops) if ((o.op === "use" || o.op === "text") && o.fill === ".") o.fill = params.color
	return rt.ops
}
