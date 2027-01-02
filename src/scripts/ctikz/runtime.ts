// Contains code translated from PGF/TikZ 3.1 (https://github.com/pgf-tikz/pgf): pgfcorepoints, pgfcorepathconstruct,
// pgfcorepathprocessing, pgfcorepathusage, pgfcorearrows, pgflibraryarrows.meta, pgflibrarycurvilinear and
// tikzlibrarybending, and \pgf@circ@find@linescale and the pin lists of CircuiTikZ
// (https://github.com/circuitikz/circuitikz).
// PGF: Copyright 2006, 2018, 2019 by Till Tantau.
// CircuiTikZ: Copyright 2007-2026 by Massimo Redaelli, 2013-2026 by Stefan Erhardt, 2015-2026 by Stefan Lindner,
// 2018-2026 by Romano Giannetti.
// PGF and CircuiTikZ may be distributed and/or modified under the LaTeX Project Public License (1.3c) and/or the GNU General
// Public License. This is NOT the original: the code was translated from TeX to TypeScript and changed.
// Report problems with it to CircuiTikZ-Designer, not to the authors of the original.

// Runtime of the generated drawing code: the part of PGF's system layer that the code calls.
// Coordinates are in pt with y up, as in PGF. This file is hand-written (not generated).

import { toPt } from "./optstore.ts"

export interface Point {
	x: number
	y: number
}

/**
 * The colors, dashes etc. of a path use. Colors are xcolor expressions or CSS colors; `.` is the
 * color that the component is drawn with, `initial` the fill color that TikZ sets before it draws
 * the node: the component's fill color, or black (also for a component drawn in another color).
 * `document` is the color of the document, black: `color=` in `to[…]` replaces it, unlike a fixed `black`.
 */
export interface Style {
	stroke: string
	fill: string
	strokeOpacity: number
	fillOpacity: number
	/** in pt, empty = solid */
	dash: number[]
	dashPhase: number
	miter: number
	evenodd: boolean
	/** indices of the `use` operations whose paths clip this one */
	clip: number[]
}

/** An operation of a path: its construction, or its use */
export type PathOp =
	| { op: "M" | "L"; p: number[] }
	| { op: "C"; p: number[] }
	| { op: "Z" }
	| ({ op: "use"; mode: string; lw: number; cap: string; join: string } & Style)

/** One drawing operation, in the same form as the LaTeX oracle traces. */
export type Op = PathOp | TextOp

/**
 * A text (\pgftext). Its box is placed at the origin of the transformation `m` (a, b, c, d, tx, ty), shifted by
 * the alignment, which needs the size of the typeset text. See texts.ts.
 */
export interface TextOp {
	op: "text"
	/** LaTeX code with font commands, e.g. `\tiny $+$` */
	text: string
	h: "left" | "center" | "right"
	v: "top" | "center" | "bottom" | "base"
	m: number[]
	fill: string
	fillOpacity: number
	clip: number[]
}

interface GState extends Style {
	lw: number
	cap: string
	join: string
	/** radii of \pgfsetcornersarced (0, 0 = sharp corners) */
	round: [number, number]
	/**
	 * the colors set last, for arrow tips (\pgf@strokecolor@global, \pgf@fillcolor@global). Not the
	 * same as stroke and fill: TikZ sets both to black for the node's text, after `draw=` and `fill=`.
	 */
	lastStroke: string
	lastFill: string
}

/** A path element while the path is built: an Op, or a rounded-corner mark before L, C or Z. */
type BuildOp = PathOp | { op: "R"; p: number[] }

/** The size of a typeset text in pt. */
export interface TextMetrics {
	w: number
	h: number
	d: number
}

/** Joins LaTeX code; a space keeps a command at the end of a part (`\\tiny`) apart from the next letter. */
function joinText(parts: (string | number)[]): string {
	let out = ""
	for (const part of parts) {
		const s = String(part)
		out += /\\[a-zA-Z@]+$/.test(out) && /^[a-zA-Z@]/.test(s) ? " " + s : s
	}
	return out
}

/** The text; "" if only font commands, spaces or struts are left (if `keepBlank`: only font commands). */
function normalizeText(text: string, keepBlank: boolean): string {
	let visible = text
		.replace(/\\fontsize\s*\{[^}]*\}\{[^}]*\}/g, "")
		.replace(/\\(tiny|small|selectfont|boldmath)(?![a-zA-Z@])/g, "")
	if (!keepBlank)
		visible = visible
			.replace(/\\vrule width 0pt height \S+ depth \S+?\\relax/g, "")
			.replace(/\\(space|relax)(?![a-zA-Z@])/g, "")
	return /^[\s{}]*$/.test(visible) ? "" : text
}

const rad = Math.PI / 180

// pgfmath works in degrees
export const sin = (d: number): number => Math.sin(d * rad)
export const cos = (d: number): number => Math.cos(d * rad)
export const tan = (d: number): number => Math.tan(d * rad)
export const asin = (x: number): number => Math.asin(x) / rad
export const acos = (x: number): number => Math.acos(x) / rad
export const atan = (x: number): number => Math.atan(x) / rad
export const atan2 = (y: number, x: number): number => Math.atan2(y, x) / rad
/**
 * Anchor names that PGF shapes declare as aliases (`\anchor{n}{\northeast}`-style copies), by
 * group. A shape whose anchor function looks a group up has all of its names, each the same point
 * as its target.
 */
export const ANCHOR_ALIASES: Record<string, Record<string, string>> = {
	compass: {
		n: "north",
		s: "south",
		e: "east",
		w: "west",
		ne: "north east",
		nw: "north west",
		se: "south east",
		sw: "south west",
	},
	vertical: { above: "north", below: "south" },
}

/**
 * CircuiTikZ's pin lists (pgfcircutils.tex, `draw only pins=1,3,5-8`): comma-separated items,
 * trimmed, blanks ignored; `a-b` is a range (either order); `all` alone is every number.
 */
export function inList(list: string, n: number): boolean {
	const items = list
		.split(",")
		.map((x) => x.trim())
		.filter((x) => x)
	if (items.length === 1 && items[0] === "all") return true
	return items.some((x) => {
		const r = /^(.*)-(.*)$/.exec(x)
		if (!r) return x === String(n)
		const [a, b] = [Number(r[1]), Number(r[2])]
		return n >= Math.min(a, b) && n <= Math.max(a, b)
	})
}

/** pgfmath's round: halves away from zero */
export const round = (x: number): number => Math.sign(x) * Math.round(Math.abs(x))

/**
 * \pgfpointborderrectangle{dx, dy}{xb, yb}: where the ray from the center along d leaves the
 * centered rectangle with upper right corner (xb, yb). PGF's fixed point is emulated in sp
 * (pgfcorepoints.code.tex): the reciprocal 8192pt / (d/8) by integer division is off by up to
 * 3e-4 relative, more than the survey's tolerance. A call instead of inline code: the emulation
 * is about 2 KiB of generated code per shape. The transpiler folds it on constants (ir.ts).
 */
export function borderRect(dx: number, dy: number, xb: number, yb: number): Point {
	const sp = (v: number) => round(v * 65536)
	const X = sp(Math.abs(dx)),
		Y = sp(Math.abs(dy)),
		XB = sp(xb),
		YB = sp(yb)
	// `<factor>\dimen` with the factor from \pgf@sys@tonumber{k}: k's integer part times v plus
	// v·fraction truncated (TeX's nx_plus_y and xn_over_d); v ≥ 0 here
	const mul = (v: number, k: number) => {
		const i = Math.trunc(k / 65536)
		return i * v + Math.trunc((v * (k - i * 65536)) / 65536)
	}
	const ca = Math.trunc(X / 8),
		cb = Math.trunc(Y / 8)
	const recip = (n: number) => Math.trunc(2 ** 29 / n)
	// the hit on the right side (y) and on the upper side (x); a tiny direction component gives
	// PGF's fallbacks (on the other axis)
	const yRight = () => mul(mul(Y, recip(ca)), XB)
	const xUpper = () => mul(mul(X, recip(cb)), YB)
	let r: [number, number]
	if (cb < ca)
		r =
			ca < 255 ? [0, YB]
			: yRight() < YB ? [XB, yRight()]
			: cb < 255 ? [XB, 0]
			: [xUpper(), YB]
	else
		r =
			cb < 255 ? [XB, 0]
			: xUpper() < XB ? [xUpper(), YB]
			: ca < 255 ? [0, YB]
			: [XB, yRight()]
	return { x: (r[0] / 65536) * (dx < 0 ? -1 : 1), y: (r[1] / 65536) * (dy < 0 ? -1 : 1) }
}

/**
 * Resolve the rounded-corner marks like PGF's \pgfprocessround (pgfcorepathprocessing.code.tex):
 * a marked corner is cut back by rx along the incoming and ry along the outgoing segment, and
 * the two cut points are joined by a curve. Ported on PGF's token model, where a curve is three
 * tokens and a closepath carries the start point of its subpath.
 */
function processRound(path: BuildOp[]): PathOp[] {
	if (!path.some((o) => o.op === "R")) return path as PathOp[]
	type K = "M" | "L" | "CA" | "CB" | "CT" | "Z" | "R"
	interface T {
		k: K
		x: number
		y: number
	}
	const toks: T[] = []
	let start = { x: 0, y: 0 }
	for (const o of path) {
		if (o.op === "Z") toks.push({ k: "Z", ...start })
		else if (o.op === "C") {
			toks.push(
				{ k: "CA", x: o.p[0], y: o.p[1] },
				{ k: "CB", x: o.p[2], y: o.p[3] },
				{ k: "CT", x: o.p[4], y: o.p[5] }
			)
		} else if (o.op === "M" || o.op === "L" || o.op === "R") {
			toks.push({ k: o.op, x: o.p[0], y: o.p[1] })
			if (o.op === "M") start = { x: o.p[0], y: o.p[1] }
		}
	}
	const out: T[] = []
	let moveto: T | undefined
	let segment: T[] = []
	let firstto: { x: number; y: number } | undefined
	let a = { x: 0, y: 0 }
	let save = { x: 0, y: 0 }
	const flush = () => {
		if (moveto) out.push(moveto)
		for (const op of segment) out.push(op)
	}
	// \pgfpointlineatdistance: from p towards q (direction (1, 0) when they coincide, like PGF)
	const atDist = (d: number, p: { x: number; y: number }, q: { x: number; y: number }) => {
		const ang = Math.atan2(q.y - p.y, q.x - p.x)
		return { x: p.x + d * Math.cos(ang), y: p.y + d * Math.sin(ang) }
	}
	/** \pgfprocess@@specialround: round the corner at t (kind k), towards c */
	const roundAt = (k: K, b: { x: number; y: number }, c: { x: number; y: number }) => {
		const a1 = atDist(save.x, b, a)
		const c1 = atDist(save.y, b, c)
		const K = 0.5522847
		segment.push(
			{ k, ...a1 },
			{ k: "CA", x: a1.x + K * (b.x - a1.x), y: a1.y + K * (b.y - a1.y) },
			{ k: "CB", x: c1.x + K * (b.x - c1.x), y: c1.y + K * (b.y - c1.y) },
			{ k: "CT", ...c1 }
		)
		a = { x: b.x, y: b.y }
		return c1
	}
	/** the point the next element starts towards, or undefined (no join: nothing to round) */
	const nextTarget = (j: number) => {
		const n = toks[j]
		if (n && (n.k === "L" || n.k === "CA" || n.k === "Z")) return n
		if (n?.k === "R") return toks[j + 1]
		return undefined
	}
	let i = 0
	while (i < toks.length) {
		const t = toks[i]
		if (t.k === "R") {
			save = { x: t.x, y: t.y }
			i++
			if (t.x === 0 && t.y === 0) continue
			const u = toks[i]
			if (!u) break
			firstto ??= { x: u.x, y: u.y }
			if (u.k === "L") {
				const c = nextTarget(i + 1)
				if (c) {
					roundAt("L", u, c)
					i++
				}
				continue
			}
			if (u.k === "CA") {
				const cb = toks[i + 1],
					ct = toks[i + 2]
				segment.push(u, cb)
				a = { x: cb.x, y: cb.y }
				const c = nextTarget(i + 3)
				if (c) {
					roundAt("CT", ct, c)
					i += 3
				} else i += 2
				continue
			}
			if (u.k === "Z" && moveto && firstto) {
				// the corner at the subpath's start; the subpath then starts after the rounding
				const c1 = roundAt("L", moveto, firstto)
				moveto = { k: "M", ...c1 }
				segment.push({ k: "Z", ...c1 })
				a = c1
				i++
				continue
			}
			continue
		}
		firstto ??= { x: t.x, y: t.y }
		a = { x: t.x, y: t.y }
		if (t.k === "M") {
			flush()
			moveto = t
			firstto = undefined
			segment = []
		} else segment.push(t)
		i++
	}
	flush()
	const ops: PathOp[] = []
	for (let j = 0; j < out.length; j++) {
		const t = out[j]
		if (t.k === "CA") {
			const b = out[j + 1],
				c = out[j + 2]
			ops.push({ op: "C", p: [t.x, t.y, b.x, b.y, c.x, c.y] })
			j += 2
		} else if (t.k === "Z") ops.push({ op: "Z" })
		else if (t.k === "M" || t.k === "L") ops.push({ op: t.k, p: [t.x, t.y] })
	}
	return ops
}

/**
 * PGF's curvilinear library (pgflibrarycurvilinear.code.tex): curve distance to Bézier time by a
 * piecewise linear table over the times t, 2t, 4t, 8t, and de Casteljau's split at a time.
 */
class Curvilinear {
	private p: Point[]
	private t: number
	private l: number[]
	constructor(a: Point, b: Point, c: Point, d: Point) {
		this.p = [a, b, c, d]
		const len = (u: Point, v: Point) => Math.hypot(v.x - u.x, v.y - u.y)
		let t = 1 / (len(a, b) + len(b, c) + len(c, d))
		let la = len(a, this.at(t).r)
		if (la > 1) {
			t /= la
			la = len(a, this.at(t).r)
		}
		const lb = la + len(this.at(t).r, this.at(2 * t).r)
		const lc = lb + len(this.at(2 * t).r, this.at(4 * t).r)
		const ld = lc + len(this.at(4 * t).r, this.at(8 * t).r)
		this.t = t
		this.l = [la, lb, lc, ld]
	}
	/** \pgfcurvilineardistancetotime */
	time(d: number): number {
		const [la, lb, lc, ld] = this.l,
			t = this.t
		if (d < la) return (d * t) / la
		if (d < lb) return t + ((d - la) * t) / (lb - la)
		if (d < lc) return 2 * t + ((d - lb) * 2 * t) / (lc - lb)
		if (d < ld) return 4 * t + ((d - lc) * 4 * t) / (ld - lc)
		return (d * 8 * t) / ld
	}
	/** \pgfpointcurveattime: the point r and the inner points of the split (q1 on level 2, b1 on level 1) */
	at(time: number): { r: Point; q1: Point; b1: Point } {
		const [p0, p1, p2, p3] = this.p
		const mix = (u: Point, v: Point) => ({ x: (1 - time) * u.x + time * v.x, y: (1 - time) * u.y + time * v.y })
		const a1 = mix(p0, p1),
			a2 = mix(p1, p2),
			b1 = mix(p2, p3)
		const q0 = mix(a1, a2),
			q1 = mix(a2, b1)
		return { r: mix(q0, q1), q1, b1 }
	}
}

/** An arrow tip in its own coordinates (x along the line, tip end at tipEnd). */
interface ArrowTip {
	tipEnd: number
	backEnd: number
	lineEnd: number
	path: ({ op: "M" | "L" | "C"; p: number[] } | { op: "Z" })[]
	mode: string
	/** the tip's own line width and join (arrows.meta tips stroke their outline) */
	lw?: number
	join?: string
	/** where the tip visually ends at the back (flex placement on curves); default backEnd */
	visualBackEnd?: number
}

const endOf = (o: Op): Point => {
	const p = (o as { p: number[] }).p
	return { x: p[p.length - 2], y: p[p.length - 1] }
}

/** The tips the CircuiTikZ shapes use, transcribed from PGF (pgfcorearrows, arrows.meta, CircuiTikZ). */
function arrowTip(spec: string, lw: number): ArrowTip {
	const m = /^([^[]*?)\s*(?:\[(.*)\])?$/.exec(spec.trim())
	const name = m?.[1] ?? spec
	// options: only "scale" (of Triangle)
	let scale = 1
	for (const o of (m?.[2] ?? "")
		.split(",")
		.map((x) => x.trim())
		.filter((x) => x)) {
		const sm = /^scale\s*=\s*([\d.]+)$/.exec(o)
		if (!sm || name !== "Triangle") throw new Error(`arrow tip options are not supported: ${spec}`)
		scale = Number(sm[1])
	}
	const M = (x: number, y: number) => ({ op: "M" as const, p: [x, y] })
	const L = (x: number, y: number) => ({ op: "L" as const, p: [x, y] })
	const L_ = L
	const C = (...p: number[]) => ({ op: "C" as const, p })
	const Z = { op: "Z" as const }
	switch (name) {
		case "latexslim": {
			const d = 0.28 + 0.3 * lw
			return {
				tipEnd: 6 * d,
				backEnd: -4 * d,
				lineEnd: 0,
				mode: "fill",
				path: [
					M(6 * d, 0),
					C(3.5 * d, 0.5 * d, -1 * d, 1.5 * d, -4 * d, 3.75 * d),
					C(-1.5 * d, 1 * d, -1.5 * d, -1 * d, -4 * d, -3.75 * d),
					C(-1 * d, -1.5 * d, 3.5 * d, -0.5 * d, 6 * d, 0),
					Z,
				],
			}
		}
		case "latex": {
			const d = 0.28 + 0.3 * lw
			return {
				tipEnd: 9 * d,
				backEnd: -1 * d,
				lineEnd: 0,
				mode: "fill",
				path: [
					M(9 * d, 0),
					C(6.3333 * d, 0.5 * d, 2 * d, 2 * d, -1 * d, 3.75 * d),
					L(-1 * d, -3.75 * d),
					C(2 * d, -2 * d, 6.3333 * d, -0.5 * d, 9 * d, 0),
				],
			}
		}
		case "Triangle Cap": {
			const len = 0.5 * lw,
				h = 0.5 * lw
			return {
				tipEnd: len,
				backEnd: 0,
				lineEnd: -0.5 * lw,
				mode: "fill",
				path: [M(-0.75 * lw, h), L(0, h), L(len, 0), L(0, -h), L(-0.75 * lw, -h), Z],
			}
		}
		case "Triangle": {
			// arrows.meta: Stealth[inset=0pt, angle=60:2.7pt 3.6], scale on length and width;
			// Stealth's setup code for a miter join, not open, not a harpoon
			const d = 2.7 + 3.6 * lw
			const L = scale * d * cos(30),
				W = scale * 2 * d * sin(30)
			const alw = Math.min(lw, 0.25 * L)
			const xc = 0.5 * Math.sqrt(4 * (L / W) ** 2 + 1) * alw
			const half = 0.5 * atan2(L, W / 2)
			const yc = (0.5 * alw) / tan(half)
			const top = cos(half) * yc
			const back = 0.5 * alw // inset 0: the back miter is half the line width
			const a = L - xc - back,
				b = W / 2 - top
			const inset = 0.5 * alw
			return {
				tipEnd: L,
				backEnd: 0,
				lineEnd: 0.25 * alw,
				visualBackEnd: 0,
				mode: alw > 0 ? "fill,stroke" : "fill",
				lw: alw,
				join: "miter",
				path: [M(a + back, 0), L_(back, b), L_(inset, 0), L_(back, -b), Z],
			}
		}
	}
	throw new Error(`unknown arrow tip ${spec}`)
}

// exact at multiples of 90°, like the build-time folding
const cosExact = (d: number): number => (d % 90 === 0 ? [1, 0, -1, 0][(((d / 90) % 4) + 4) % 4] : cos(d))
const sinExact = (d: number): number => cosExact(d - 90)

export class Runtime {
	ops: Op[] = []
	private path: BuildOp[] = []
	private cur: Point = { x: 0, y: 0 }
	private start: Point = { x: 0, y: 0 }
	private gs: GState
	private stack: GState[] = []
	private result: Point = { x: 0, y: 0 }
	/**
	 * The size of the node. As in LaTeX, it applies to the points of the paths and to the texts, but not to line widths,
	 * dashes, arrow tips and the radii of rounded corners. The generated code doesn't see it: its coordinates, also
	 * `cur` and the anchors, are the ones of the unscaled node.
	 */
	private readonly scaleX: number
	private readonly scaleY: number

	constructor(lineWidth = 0.4, scaleX = 1, scaleY = 1) {
		this.scaleX = scaleX
		this.scaleY = scaleY
		this.gs = {
			lw: lineWidth,
			cap: "butt",
			join: "miter",
			stroke: ".",
			fill: "initial",
			strokeOpacity: 1,
			fillOpacity: 1,
			dash: [],
			dashPhase: 0,
			miter: 10,
			evenodd: false,
			clip: [],
			round: [0, 0],
			lastStroke: "document",
			lastFill: "document",
		}
	}

	// ------------------------------------------------------------------ path

	private scaled(...p: number[]): number[] {
		return p.map((v, i) => v * (i % 2 ? this.scaleY : this.scaleX))
	}
	moveto(x: number, y: number): void {
		this.path.push({ op: "M", p: this.scaled(x, y) })
		this.cur = this.start = { x, y }
	}
	/** like \pgf@roundcornerifneeded: the corner at the end of the next element is rounded */
	private roundMark(): void {
		const [rx, ry] = this.gs.round
		if (rx !== 0 || ry !== 0) this.path.push({ op: "R", p: [rx, ry] })
	}
	lineto(x: number, y: number): void {
		this.roundMark()
		this.path.push({ op: "L", p: this.scaled(x, y) })
		this.cur = { x, y }
	}
	curveto(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void {
		this.roundMark()
		this.path.push({ op: "C", p: this.scaled(x1, y1, x2, y2, x, y) })
		this.cur = { x, y }
	}
	closepath(): void {
		this.roundMark()
		this.path.push({ op: "Z" })
		this.cur = this.start
	}
	rect(x: number, y: number, w: number, h: number): void {
		if (this.transformed) {
			// \pgf@specialrect
			this.moveto(x + w, y + h)
			this.lineto(x, y + h)
			this.lineto(x, y)
			this.lineto(x + w, y)
			this.closepath()
			this.moveto(x, y)
			return
		}
		this.moveto(x, y)
		this.lineto(x + w, y)
		this.lineto(x + w, y + h)
		this.lineto(x, y + h)
		this.closepath()
	}
	/**
	 * \pgfpatharc with angles known only at runtime, split like PGF into pieces of at most 90°.
	 * m = the linear part of the transformation (a, b, c, d as in \pgftransformcm).
	 */
	arc(a: number, b: number, rx: number, ry: number, ma: number, mb: number, mc: number, md: number): void {
		const vec = (deg: number, r1: number, r2: number): Point => {
			const x = r1 * cosExact(deg),
				y = r2 * sinExact(deg)
			return { x: ma * x + mc * y, y: mb * x + md * y }
		}
		const piece = (a: number, b: number) => {
			const span = Math.abs(b - a)
			const k = span === 90 ? 0.55228475 : 1.333333333 * Math.tan((0.25 * span * Math.PI) / 180)
			const l = this.cur
			const v1 = vec(b > a ? a + 90 : a - 90, rx * k, ry * k)
			const pa = vec(a, rx, ry),
				pb = vec(b, rx, ry)
			const t = { x: l.x - pa.x + pb.x, y: l.y - pa.y + pb.y }
			const v2 = vec(b > a ? b - 90 : b + 90, rx * k, ry * k)
			this.curveto(l.x + v1.x, l.y + v1.y, t.x + v2.x, t.y + v2.y, t.x, t.y)
		}
		for (;;) {
			const span = Math.abs(a - b)
			if (!(span > 90)) break
			const next = b > a ? a + (span > 115 ? 90 : 60) : a - (span > 115 ? 90 : 60)
			piece(a, next)
			a = next
		}
		piece(a, b)
	}
	/**
	 * \pgfpatharcto{rx}{ry}{phi}{large}{sweep}{end}: an SVG-style elliptical arc from the current
	 * point to `end` (in the shape's coordinates; m = the transformation). Follows PGF's
	 * conversion to center and angles, then draws \pgfpatharcaxes, an arc of radius 1pt under the
	 * axes transformation.
	 */
	arcTo(
		rx: number,
		ry: number,
		phi: number,
		large: number,
		sweep: number,
		ex: number,
		ey: number,
		ma: number,
		mb: number,
		mc: number,
		md: number,
		mtx: number,
		mty: number
	): void {
		rx = Math.abs(rx)
		ry = Math.abs(ry)
		const toCanvas = (x: number, y: number): Point => ({ x: ma * x + mc * y + mtx, y: mb * x + md * y + mty })
		if (rx === 0 || ry === 0) {
			const q = toCanvas(ex, ey)
			return this.lineto(q.x, q.y)
		}
		const fA = large !== 0 ? 1 : 0,
			fS = sweep !== 0 ? 1 : 0
		// the start in the shape's coordinates
		const det = ma * md - mb * mc
		const dx = this.cur.x - mtx,
			dy = this.cur.y - mty
		const xa = (md * dx - mc * dy) / det,
			ya = (ma * dy - mb * dx) / det
		if (xa === ex && ya === ey) return
		const c = cos(phi),
			s = sin(phi)
		const hx = (xa - ex) / 2,
			hy = (ya - ey) / 2
		const xp = c * hx + s * hy,
			yp = -s * hx + c * hy
		const lambda = (xp / rx) ** 2 + (yp / ry) ** 2
		if (lambda > 1) {
			rx *= Math.sqrt(lambda)
			ry *= Math.sqrt(lambda)
		}
		const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp
		const den = rx * rx * yp * yp + ry * ry * xp * xp
		let factor = num / den < 0 ? 0 : Math.sqrt(num / den)
		if (fA === fS) factor = -factor
		const cxp = (factor * rx * yp) / ry,
			cyp = (-factor * ry * xp) / rx
		const angle = (vx: number, vy: number) => {
			const t = acos(vx / Math.hypot(vx, vy))
			return vy < 0 ? -t : t
		}
		const t0 = angle((xp - cxp) / rx, (yp - cyp) / ry)
		let t1 = angle((-xp - cxp) / rx, (-yp - cyp) / ry)
		const delta = Math.abs(t0 - t1)
		if (fA === 0 ? delta > 180 : delta < 180) t1 += t1 > t0 ? -360 : 360
		// axes (rx at phi, ry at phi + 90) after the shape's transformation
		const ux = rx * c,
			uy = rx * s,
			vx = -ry * s,
			vy = ry * c
		this.arc(t0, t1, 1, 1, ma * ux + mc * uy, mb * ux + md * uy, ma * vx + mc * vy, mb * vx + md * vy)
	}
	currentPoint(): Point {
		return this.cur
	}
	/**
	 * \pgftransformationadjustments: the factor for lengths along (x, y) which don't scale with the node. The vector
	 * already has the transformations inside the shape.
	 */
	transformAdjust(x: number, y: number): number {
		return 1 / Math.hypot(x * this.scaleX, y * this.scaleY)
	}
	/** CircuiTikZ's \pgf@circ@find@linescale, with the determinant of the transformations inside the shape */
	lineScale(determinant: number): number {
		return 1 / Math.sqrt(Math.abs(determinant * this.scaleX * this.scaleY))
	}

	/**
	 * Use the path. With arrow tips or shortening (only for stroked paths), this does what PGF's
	 * \pgfusepath does: shorten the last subpath at both ends, stroke, then draw the start tip and
	 * the end tip. Tips are drawn in canvas coordinates (the shape's transformation does not apply).
	 */
	usePath(mode: string, start = "", end = "", shortenStart = 0, shortenEnd = 0): void {
		const modes = mode.split(",").filter((m) => m && m !== "discard" && m !== "bbox")
		const path = processRound(this.path)
		this.path = path
		let tips: (() => void)[] = []
		if ((start || end || shortenStart || shortenEnd) && modes.includes("stroke") && !modes.includes("clip"))
			tips = this.prepareTips(start, end, shortenStart, shortenEnd)
		if (modes.length && this.path.length) {
			// not push(...path): it fails if there are too many
			for (const op of path) this.ops.push(op)
			const { round: _r, lastStroke: _s, lastFill: _f, ...style } = this.gs
			this.ops.push({ op: "use", mode: modes.sort().join(","), ...style })
			// the state is shared with the ops and the saved states: replace the array, don't change it
			if (modes.includes("clip")) this.gs.clip = [...this.gs.clip, this.ops.length - 1]
		}
		this.path = []
		for (const t of tips) t()
	}

	/** Shorten the path for the tips; returns the functions that draw them (start first). */
	private prepareTips(start: string, end: string, shortenStart: number, shortenEnd: number): (() => void)[] {
		// the rounded corners are already resolved (usePath)
		const p = this.path as Op[]
		// PGF puts tips only on the last subpath, and none on a closed one
		let first = p.length - 1
		while (first > 0 && p[first].op !== "M") first--
		if (!p.length || p[p.length - 1].op === "Z" || p[first].op !== "M") return []
		const lw = this.gs.lw
		const out: (() => void)[] = []
		const pt = (o: Op, i: number): Point => {
			const q = (o as { p: number[] }).p
			return { x: q[i], y: q[i + 1] }
		}
		const toward = (from: Point, to: Point, d: number): Point => {
			const a = Math.atan2(to.y - from.y, to.x - from.x)
			return { x: from.x + d * Math.cos(a), y: from.y + d * Math.sin(a) }
		}
		const setPt = (o: Op, i: number, q: Point) => {
			const a = (o as { p: number[] }).p
			a[i] = q.x
			a[i + 1] = q.y
		}
		const plan = (spec: string, extra: number) => {
			const tip = spec ? arrowTip(spec, lw) : undefined
			const shorten = (tip ? tip.tipEnd - tip.lineEnd : 0) + extra
			const total = (tip ? tip.tipEnd - tip.backEnd : 0) + extra
			return { tip, shorten, total }
		}
		// end: the last point and its reference (previous point, or the curve's second control)
		const e = plan(end, shortenEnd)
		const s = plan(start, shortenStart)
		const last = p[p.length - 1]
		let endDraw: (() => void) | undefined
		// CircuiTikZ loads TikZ's bending library (arrows=[flex]): at a curve, the shortening follows
		// the curve and the tip is placed by curve distance (see Curvilinear)
		if ((e.tip || e.shorten) && last.op === "C") {
			const curve = new Curvilinear(pt(last, 4), pt(last, 2), pt(last, 0), endOf(p[p.length - 2]))
			if (e.tip) {
				const tip = e.tip
				const extra = e.total - (tip.tipEnd - tip.backEnd)
				const at = curve.at(curve.time(extra)).r,
					from = curve.at(curve.time(extra + tip.tipEnd - (tip.visualBackEnd ?? tip.backEnd))).r
				endDraw = () => this.drawTip(tip, from, at, -tip.tipEnd)
			}
			if (e.shorten) {
				const { r, q1, b1 } = curve.at(curve.time(e.shorten))
				last.p = [b1.x, b1.y, q1.x, q1.y, r.x, r.y]
			}
		} else if (e.tip || e.shorten) {
			// a line (reference: the previous point) or a lone moveto (no direction)
			const tipPt = pt(last, 0)
			const ref = last.op === "M" ? tipPt : endOf(p[p.length - 2])
			if (e.shorten && last.op !== "M") setPt(last, 0, toward(tipPt, ref, e.shorten))
			if (e.tip) endDraw = () => this.drawTip(e.tip!, ref, tipPt, -e.total - e.tip!.backEnd)
		}
		if (s.tip || s.shorten) {
			const startPt = pt(p[first], 0)
			const next = p[first + 1]
			if (next?.op === "C") {
				const curve = new Curvilinear(startPt, pt(next, 0), pt(next, 2), pt(next, 4))
				if (s.tip) {
					const tip = s.tip
					const extra = s.total - (tip.tipEnd - tip.backEnd)
					const at = curve.at(curve.time(extra)).r,
						from = curve.at(curve.time(extra + tip.tipEnd - (tip.visualBackEnd ?? tip.backEnd))).r
					out.push(() => this.drawTip(tip, from, at, -tip.tipEnd))
				}
				if (s.shorten) {
					const { r, q1, b1 } = curve.at(curve.time(s.shorten))
					setPt(p[first], 0, r)
					next.p = [q1.x, q1.y, b1.x, b1.y, next.p[4], next.p[5]]
				}
			} else if (next) {
				const ref = endOf(next)
				if (s.shorten) setPt(p[first], 0, toward(startPt, ref, s.shorten))
				if (s.tip) out.push(() => this.drawTip(s.tip!, ref, startPt, -s.total - s.tip!.backEnd))
			} else if (s.tip) out.push(() => this.drawTip(s.tip!, startPt, startPt, -s.total - s.tip!.backEnd))
		}
		if (endDraw) out.push(endDraw)
		return out
	}

	/**
	 * A tip pointing from `from` to `at` (PGF's \pgftransformarrow), its local x shifted by
	 * `shift` (straight: −tipEnd − extra shortening, so the tip end is at the line's end).
	 */
	private drawTip(tip: ArrowTip, from: Point, at: Point, shift: number): void {
		const a = Math.atan2(at.y - from.y, at.x - from.x)
		const c = Math.cos(a),
			s = Math.sin(a)
		const tr = (x: number, y: number) => [at.x + c * (x + shift) - s * y, at.y + s * (x + shift) + c * y]
		const saved = this.path
		this.path = tip.path.map((o) =>
			o.op === "Z" ? o : { op: o.op, p: o.p.flatMap((_, i) => (i % 2 ? [] : tr(o.p[i], o.p[i + 1]))) }
		)
		const { fill, lw, join, dash } = this.gs
		// \pgf@arrows@color@setup
		if (this.gs.lastStroke !== this.gs.lastFill) this.gs.fill = this.gs.lastStroke
		this.gs.dash = []
		if (tip.lw !== undefined) this.gs.lw = tip.lw
		if (tip.join) this.gs.join = tip.join
		this.usePath(tip.mode)
		Object.assign(this.gs, { fill, lw, join, dash })
		this.path = saved
	}

	// ------------------------------------------------------------------ state

	setLineWidth(w: number): void {
		this.gs.lw = w
	}
	setCap(c: string): void {
		this.gs.cap = c
	}
	setJoin(j: string): void {
		this.gs.join = j
	}
	setMiterLimit(m: number): void {
		this.gs.miter = m
	}
	setFillRule(r: string): void {
		this.gs.evenodd = r === "evenodd"
	}
	setDash(phase: number, ...pattern: number[]): void {
		this.gs.dash = pattern
		this.gs.dashPhase = phase
	}
	/** a dash pattern given as PGF text, e.g. "{2pt}{0.1cm}" (without a unit: pt) */
	setDashSpec(phase: number, spec: string): void {
		const length = (t: string) => (/^\s*[-+]?[\d.]+\s*$/.test(t) ? Number(t) : toPt(t))
		this.setDash(phase, ...[...spec.matchAll(/\{([^{}]*)\}/g)].map((m) => length(m[1])))
	}
	setColor(c: string): void {
		this.gs.stroke = this.gs.fill = this.gs.lastStroke = this.gs.lastFill = c
	}
	setStrokeColor(c: string): void {
		this.gs.stroke = this.gs.lastStroke = c
	}
	setFillColor(c: string): void {
		this.gs.fill = this.gs.lastFill = c
	}
	setFillOpacity(o: number): void {
		this.gs.fillOpacity = o
	}
	setStrokeOpacity(o: number): void {
		this.gs.strokeOpacity = o
	}
	setCornersArced(x: number, y: number): void {
		this.gs.round = [x, y]
	}
	/** \pgfscope; like PGF, it starts with an empty path */
	save(): void {
		this.path = []
		this.stack.push({ ...this.gs })
	}
	restore(): void {
		const s = this.stack.pop()
		if (!s) throw new Error("restore without save")
		this.gs = s
	}

	/** Only for the comparison with LaTeX: keep texts with nothing but spaces. */
	keepBlankTexts = false
	/** Only for the comparison with LaTeX: the node is rotated, PGF then draws rectangles in another order. */
	transformed = false

	/** The sizes of typeset texts, for drawings that depend on them (set by the caller). */
	metrics: (text: string) => TextMetrics | undefined = () => undefined

	/** pgfmath's height("…"), in the document's font */
	textHeight(...parts: (string | number)[]): number {
		const size = this.metrics(joinText(parts))
		if (!size) throw new Error(`no size of the text ${joinText(parts)}`)
		return size.h
	}

	/** \pgftext; the parts are LaTeX code and option values. An empty text draws nothing. */
	text(
		h: TextOp["h"],
		v: TextOp["v"],
		a: number,
		b: number,
		c: number,
		d: number,
		tx: number,
		ty: number,
		...parts: (string | number)[]
	): void {
		const { fill, fillOpacity, clip } = this.gs
		const text = normalizeText(joinText(parts), this.keepBlankTexts)
		const m = this.scaled(a, b, c, d, tx, ty)
		if (text) this.ops.push({ op: "text", text, h, v, m, fill, fillOpacity, clip: [...clip] })
	}

	// ------------------------------------------------------------------ anchors

	/** an error that LaTeX would report (e.g. an anchor `in 5` of a gate with 2 inputs) */
	fail(msg: string): never {
		throw new Error(msg)
	}

	setResult(x: number, y: number): void {
		this.result = { x, y }
	}
	takeResult(): Point {
		return this.result
	}
}
