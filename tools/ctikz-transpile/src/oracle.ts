import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Runtime, type Op } from "./runtime.ts"
import { CTIKZ_DIR } from "./load.ts"

// The oracle: draws the same shapes with real LaTeX, with PGF's system layer redefined to write
// every path operation to a trace file, and compares the trace with the generated code.

const here = dirname(fileURLToPath(import.meta.url))

type Value = number | string | boolean

export interface Case {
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
  \def\pgfsys@stroke{\ctz@w{use stroke}}%
  \def\pgfsys@fill{\ctz@w{use fill}}%
  \def\pgfsys@fillstroke{\ctz@w{use fill,stroke}}%
  \def\pgfsys@discardpath{\ctz@w{use discard}}%
  \def\pgfsys@clipnext{\ctz@w{clipnext}}%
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
	for (const [k, v] of Object.entries(c.params)) {
		if (k === "lineWidth" || k === "bipoles/length") continue
		const fk = c.flagKeys?.[k]
		if (fk) {
			// the flag itself where known: the keys may switch other flags too (component text/down)
			if (v !== c.defaults?.[k] && fk.flag) flags.push(`\\csname ${fk.flag}${v ? "true" : "false"}\\endcsname`)
			else if (v !== c.defaults?.[k]) switches.push(v ? fk.on : fk.off)
		} else if (typeof v === "string") keys.push(`${k}={${v}}`)
		else keys.push(`${k}=${fmt(v)}${c.lengthKeys?.includes(k) ? "pt" : ""}`)
	}
	if (c.params["bipoles/length"] !== undefined) keys.push(`bipoles/length=${fmt(c.params["bipoles/length"])}pt`)
	if (switches.length) keys.unshift(...switches.map((s) => (s.startsWith("/") ? s : `/tikz/circuitikz/${s}`)))
	return [
		`\\makeatletter\\ctz@w{BEGIN ${i}}\\makeatother`,
		"\\begingroup",
		`\\pgfkeys{/tikz/circuitikz/.cd, ${keys.join(", ")}}`,
		...(flags.length ? [`\\makeatletter${flags.join("")}\\makeatother`] : []),
		`\\begin{tikzpicture}[line width=${fmt(c.params.lineWidth ?? 0.4)}pt]`,
		`\\node[shape=${c.shape}${c.options ? `, ${c.options}` : ""}] (n) at (0,0) {};`,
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

function parseTrace(text: string, n: number): Trace[] {
	const traces: Trace[] = Array.from({ length: n }, () => ({ ops: [], anchors: new Map() }))
	let cur: Op[] | undefined
	let trace: Trace | undefined
	let path: Op[] = []
	let clip = false
	// cm: the low-level transformation (\pgfsys@transformcm, e.g. for arrow tips), applied here
	const initial = () => ({ lw: 0.4, cap: "butt", join: "miter", cm: [1, 0, 0, 1, 0, 0] })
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
				break
			case "use": {
				const modes = a[0].split(",").filter((m) => m !== "discard")
				if (clip) modes.push("clip")
				clip = false
				if (modes.length && path.length) {
					cur.push(...path, {
						op: "use",
						mode: modes.sort().join(","),
						lw: gs.lw,
						cap: gs.cap,
						join: gs.join,
					})
				}
				path = []
				break
			}
			case "W":
				gs.lw = pt(a[0])
				break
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
		if (x.op === "use" && y.op === "use") {
			if (x.mode !== y.mode) return `op ${i}: mode ${x.mode} vs ${y.mode}`
			if (Math.abs(x.lw - y.lw) > tol) return `op ${i}: line width ${x.lw} vs ${y.lw}`
			if (x.cap !== y.cap || x.join !== y.join)
				return `op ${i}: cap/join ${x.cap}/${x.join} vs ${y.cap}/${y.join}`
		}
	}
	return undefined
}

export function runGenerated(
	draw: (rt: Runtime, p: Record<string, Value>) => void,
	params: Record<string, Value>
): Op[] {
	const rt = new Runtime(typeof params.lineWidth === "number" ? params.lineWidth : 0.4)
	draw(rt, params)
	return rt.ops
}
