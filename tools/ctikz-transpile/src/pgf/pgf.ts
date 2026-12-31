// Contains code translated from PGF/TikZ 3.1 (https://github.com/pgf-tikz/pgf): pgfcorepoints, pgfcorepathconstruct,
// pgfcoretransformations and pgfcorescopes.
// PGF: Copyright 2018, 2019 by Till Tantau.
// PGF may be distributed and/or modified under the LaTeX Project Public License (1.3c) and/or the GNU General
// Public License. This is NOT the original: the code was translated from TeX to TypeScript and changed.
// Report problems with it to CircuiTikZ-Designer, not to the authors of the original.

import { isNum, op, variable, type V } from "../ir.ts"
import { TexError, valueToks, type Engine } from "../tex/engine.ts"
import { CAT, ch, cs, isSpace, toksToString, type Tok } from "../tex/tokens.ts"
import { pgfmathParse } from "./pgfmath.ts"
import { splitTop, trim } from "./pgfkeys.ts"

// PGF's basic layer, natively. Points are evaluated by running their code and reading \pgf@x and
// \pgf@y. The transformation matrix lives in registers, so TeX groups scope it as in PGF, and path
// operations are emitted in canvas coordinates (already transformed). PGF's arc algorithm runs
// here too, so the runtime only receives lines and curves, like PGF's system layer.

interface Pt {
	x: V
	y: V
}

/** Registers used by the PGF layer, allocated once. */
interface Regs {
	x: number
	y: number
	lw: number
	cm: { a: number; b: number; c: number; d: number; tx: number; ty: number }
}

export class Pgf {
	e: Engine
	r: Regs

	constructor(e: Engine) {
		this.e = e
		const reg = (name: string) => {
			const m = e.meaning(name)
			if (!m || m.t !== "reg") throw new TexError(`prelude did not define \\${name}`)
			return m.idx
		}
		this.r = {
			x: reg("pgf@x"),
			y: reg("pgf@y"),
			lw: reg("pgflinewidth"),
			cm: {
				a: reg("ctz@cm@a"),
				b: reg("ctz@cm@b"),
				c: reg("ctz@cm@c"),
				d: reg("ctz@cm@d"),
				tx: reg("ctz@cm@tx"),
				ty: reg("ctz@cm@ty"),
			},
		}
		this.install()
	}

	// ------------------------------------------------------------------ registers

	private get(idx: number): V {
		return this.e.getReg("dimen", idx)
	}
	private set(idx: number, v: V, global = false): void {
		this.e.setReg("dimen", idx, v, global)
	}

	/** Set \pgf@x and \pgf@y (a point "result"). */
	setPoint(p: Pt): void {
		this.set(this.r.x, p.x)
		this.set(this.r.y, p.y)
	}

	/** Evaluate point code in a group and return \pgf@x, \pgf@y. */
	evalPoint(toks: Tok[]): Pt {
		const e = this.e
		e.beginGroup("native")
		e.execToks(toks)
		const p = { x: this.get(this.r.x), y: this.get(this.r.y) }
		e.endGroup("native")
		return p
	}

	private math(toks: Tok[]): V {
		return pgfmathParse(this.e, toks)
	}

	// ------------------------------------------------------------------ transformation

	cm() {
		const c = this.r.cm
		return {
			a: this.get(c.a),
			b: this.get(c.b),
			c: this.get(c.c),
			d: this.get(c.d),
			tx: this.get(c.tx),
			ty: this.get(c.ty),
		}
	}

	private setCm(m: ReturnType<Pgf["cm"]>): void {
		const c = this.r.cm
		this.set(c.a, m.a)
		this.set(c.b, m.b)
		this.set(c.c, m.c)
		this.set(c.d, m.d)
		this.set(c.tx, m.tx)
		this.set(c.ty, m.ty)
	}

	/** Apply a new transformation before the existing one (PGF's \pgftransformcm). */
	concat(a2: V, b2: V, c2: V, d2: V, sx: V, sy: V): void {
		const m = this.cm()
		const add = (p: V, q: V) => op("+", p, q)
		const mul = (p: V, q: V) => op("*", p, q)
		this.setCm({
			a: add(mul(m.a, a2), mul(m.c, b2)),
			b: add(mul(m.b, a2), mul(m.d, b2)),
			c: add(mul(m.a, c2), mul(m.c, d2)),
			d: add(mul(m.b, c2), mul(m.d, d2)),
			tx: add(add(mul(m.a, sx), mul(m.c, sy)), m.tx),
			ty: add(add(mul(m.b, sx), mul(m.d, sy)), m.ty),
		})
	}

	transform(p: Pt): Pt {
		const m = this.cm()
		return {
			x: op("+", op("+", op("*", m.a, p.x), op("*", m.c, p.y)), m.tx),
			y: op("+", op("+", op("*", m.b, p.x), op("*", m.d, p.y)), m.ty),
		}
	}

	/** Transform a vector (no translation). */
	private transformVec(p: Pt): Pt {
		const m = this.cm()
		return {
			x: op("+", op("*", m.a, p.x), op("*", m.c, p.y)),
			y: op("+", op("*", m.b, p.x), op("*", m.d, p.y)),
		}
	}

	/**
	 * The linear part [a, b, c, d] of the transformation that the node is drawn in, e.g. its rotation. Paths are
	 * emitted in the node's own coordinates; only code that asks for the transformation sees it, such as
	 * instruments with upright text. Inputs of the generated code, or the identity.
	 */
	outer: [V, V, V, V] = [1, 0, 0, 1]

	/** Makes the linear part the identity, together with the outer transformation. */
	private resetNontranslations(): void {
		const m = this.cm()
		const [a, b, c, d] = this.outer
		const det = op("-", op("*", a, d), op("*", b, c))
		const div = (x: V) => op("/", x, det)
		this.setCm({ ...m, a: div(d), b: div(op("neg", b)), c: div(op("neg", c)), d: div(a) })
	}

	private rotate(angle: V): void {
		const c = op("cos", angle)
		const s = op("sin", angle)
		this.concat(c, s, op("neg", s), c, 0, 0)
	}

	/**
	 * Emits a text at the origin of the current transformation. Its LaTeX code is expanded as far as CircuiTikZ's
	 * macros go; what is left is typeset later (see textTable.ts). Option values in it become arguments of their own,
	 * which the runtime joins.
	 */
	text(toks: Tok[], h: string, v: string): void {
		const e = this.e
		const parts: (string | V)[] = []
		let cur = ""
		let prev: Tok | undefined
		for (const t of e.expandFully(toks)) {
			// a text without a width, on one side of the point
			if (t.k === "cs" && (t.name === "llap" || t.name === "rlap")) {
				h = t.name === "llap" ? "right" : "left"
				continue
			}
			if (t.k === "sym") {
				if (cur) parts.push(cur)
				cur = ""
				parts.push(t.v)
			} else if (isSpace(t) && (!prev || prev.k === "cs" || prev.k === "sym" || isSpace(prev))) {
				// TeX would skip this space when it reads the code again
				cur += "\\space "
			} else cur += toksToString([t])
			prev = t
		}
		if (cur) parts.push(cur)
		const m = this.cm()
		e.emit({ k: "call", fn: "text", args: [h, v, m.a, m.b, m.c, m.d, m.tx, m.ty, ...parts] })
	}

	private isIdentity(): boolean {
		const m = this.cm()
		// \ifpgf@pt@identity: only the linear part counts, translations are allowed
		return m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1
	}

	// ------------------------------------------------------------------ path

	/**
	 * > 0 while saved anchors and anchors are computed: like PGF's \pgfinterruptpath there, path
	 * construction in them (vcc's text anchor extends the bounding box with movetos) is dropped.
	 */
	interrupted = 0

	/** Run f with path construction dropped. */
	interruptPath<T>(f: () => T): T {
		this.interrupted++
		try {
			return f()
		} finally {
			this.interrupted--
		}
	}

	private emitPath(fn: string, ...args: V[]): void {
		if (this.interrupted) return
		this.e.emit({ k: "call", fn, args })
	}

	moveto(p: Pt): void {
		const q = this.transform(p)
		this.emitPath("moveto", q.x, q.y)
	}

	lineto(p: Pt): void {
		const q = this.transform(p)
		this.emitPath("lineto", q.x, q.y)
	}

	curvetoCanvas(c1: Pt, c2: Pt, q: Pt): void {
		this.emitPath("curveto", c1.x, c1.y, c2.x, c2.y, q.x, q.y)
	}

	/** \pgfpatharc: PGF splits the arc in pieces of at most 90° (115° → 90°/60° steps). */
	arc(startAngle: V, endAngle: V, rx: V, ry: V): void {
		if (!isNum(startAngle) || !isNum(endAngle)) {
			// the split into pieces depends on the angles: the runtime does it
			const m = this.cm()
			this.emitPath("arc", startAngle, endAngle, rx, ry, m.a, m.b, m.c, m.d)
			return
		}
		let a = startAngle
		const b = endAngle
		for (;;) {
			const span = Math.abs(a - b)
			if (!(span > 90)) break
			const step = span > 115 ? 90 : 60
			const next = b > a ? a + step : a - step
			this.arcPiece(a, next, rx, ry)
			a = next
		}
		this.arcPiece(a, b, rx, ry)
	}

	private arcPiece(a: number, b: number, rx: V, ry: V): void {
		const span = Math.abs(b - a)
		const k = span === 90 ? 0.55228475 : 1.333333333 * Math.tan((0.25 * span * Math.PI) / 180)
		const ta = op("*", rx, k)
		const tb = op("*", ry, k)
		const polar = (deg: number, r1: V, r2: V): Pt => ({ x: op("*", r1, cosd(deg)), y: op("*", r2, sind(deg)) })
		// the current point is known only at runtime (it changes in loops)
		const cp = this.e.newVar("cp")
		this.e.emit({ k: "query", name: cp, fn: "currentPoint" })
		const lx = variable(`${cp}.x`)
		const ly = variable(`${cp}.y`)
		// first support vector
		const v1 = this.transformVec(polar(b > a ? a + 90 : a - 90, ta, tb))
		const c1 = { x: op("+", lx, v1.x), y: op("+", ly, v1.y) }
		// target
		const pa = this.transformVec(polar(a, rx, ry))
		const pb = this.transformVec(polar(b, rx, ry))
		const target = { x: op("+", op("-", lx, pa.x), pb.x), y: op("+", op("-", ly, pa.y), pb.y) }
		// second support vector
		const v2 = this.transformVec(polar(b > a ? b - 90 : b + 90, ta, tb))
		const c2 = { x: op("+", target.x, v2.x), y: op("+", target.y, v2.y) }
		this.curvetoCanvas(c1, c2, target)
	}

	rect(corner: Pt, size: Pt): void {
		const arced = this.e.isDefined("ctz@arced") && this.e.expandToString([cs("ctz@arced")]) !== ""
		if (this.isIdentity() && !arced) {
			const q = this.transform(corner)
			this.emitPath("rect", q.x, q.y, size.x, size.y)
			return
		}
		// \pgf@specialrect: starts at the opposite corner and ends with a moveto to the first
		const a = { x: op("+", corner.x, size.x), y: op("+", corner.y, size.y) }
		this.moveto(a)
		this.lineto({ x: corner.x, y: a.y })
		this.lineto(corner)
		this.lineto({ x: a.x, y: corner.y })
		this.emitPath("closepath")
		this.moveto(corner)
	}

	// ------------------------------------------------------------------ natives

	private install(): void {
		const e = this.e
		const N = (name: string, fn: () => void) => e.defineNative(name, fn)
		const arg = () => e.readArg()
		const point = () => this.evalPoint(arg())

		// points
		N("pgfpoint", () => {
			const x = this.math(arg())
			const y = this.math(arg())
			this.setPoint({ x, y })
		})
		N("pgfpointpolar", () => {
			const angle = this.math(arg())
			const [r1, r2] = this.radii(arg())
			this.setPoint({ x: op("*", r1, op("cos", angle)), y: op("*", r2, op("sin", angle)) })
		})
		N("pgfpointadd", () => {
			const a = point()
			const b = point()
			this.setPoint({ x: op("+", a.x, b.x), y: op("+", a.y, b.y) })
		})
		N("pgfpointdiff", () => {
			const a = point()
			const b = point()
			this.setPoint({ x: op("-", b.x, a.x), y: op("-", b.y, a.y) })
		})
		N("pgfpointscale", () => {
			const f = this.math(arg())
			const p = point()
			this.setPoint({ x: op("*", f, p.x), y: op("*", f, p.y) })
		})
		// \pgfpointintersectionoflines{p1}{p2}{p3}{p4}: where line p1–p2 meets p3–p4. PGF processes
		// p2, p1, p4, p3 in that order (an argument may read \pgf@xa before PGF changes it) and
		// computes in fixed point; this is the exact point
		N("pgfpointintersectionoflines", () => {
			const [a1, a2, a3, a4] = [arg(), arg(), arg(), arg()]
			const p2 = this.evalPoint(a2)
			const p1 = this.evalPoint(a1)
			const p4 = this.evalPoint(a4)
			const p3 = this.evalPoint(a3)
			const c1 = op("-", op("*", p1.x, p2.y), op("*", p1.y, p2.x))
			const c2 = op("-", op("*", p3.x, p4.y), op("*", p3.y, p4.x))
			const dx1 = op("-", p1.x, p2.x),
				dy1 = op("-", p1.y, p2.y)
			const dx2 = op("-", p3.x, p4.x),
				dy2 = op("-", p3.y, p4.y)
			const den = op("-", op("*", dx1, dy2), op("*", dy1, dx2))
			this.setPoint({
				x: op("/", op("-", op("*", c1, dx2), op("*", dx1, c2)), den),
				y: op("/", op("-", op("*", c1, dy2), op("*", dy1, c2)), den),
			})
		})
		// (\pgfpointlineattime is PGF's own TeX in the prelude: its register use is visible)
		// \pgfpointborderellipse{dir}{radii}: the ray from the center along dir meets the ellipse
		// (PGF's fixed-point steps compute the same point)
		N("pgfpointborderellipse", () => {
			const d = point()
			const r = point()
			const t = op("atan2", op("/", d.y, r.y), op("/", d.x, r.x))
			this.setPoint({ x: op("*", r.x, op("cos", t)), y: op("*", r.y, op("sin", t)) })
		})
		// \pgfpointborderrectangle{dir}{upper right corner}: the same for a centered rectangle, with
		// PGF's fixed point (runtime.ts borderRect)
		N("pgfpointborderrectangle", () => {
			const d = point()
			const c = point()
			this.setPoint({ x: op("brx", d.x, d.y, c.x, c.y), y: op("bry", d.x, d.y, c.x, c.y) })
		})
		// like PGF: the direction through atan2, so a zero vector gives (1, 0)
		N("pgfpointnormalised", () => {
			const p = point()
			const a = op("atan2", p.y, p.x)
			this.setPoint({ x: op("cos", a), y: op("sin", a) })
		})
		N("pgfextractx", () => {
			const t = arg().find((x) => x.k === "cs")!
			const p = point()
			const m = e.meaningOf(t)
			if (!m || m.t !== "reg") throw new TexError("\\pgfextractx needs a register")
			e.setReg("dimen", m.idx, p.x)
		})
		N("pgfextracty", () => {
			const t = arg().find((x) => x.k === "cs")!
			const p = point()
			const m = e.meaningOf(t)
			if (!m || m.t !== "reg") throw new TexError("\\pgfextracty needs a register")
			e.setReg("dimen", m.idx, p.y)
		})

		// path construction
		N("pgfpathmoveto", () => this.moveto(point()))
		N("pgfpathlineto", () => this.lineto(point()))
		N("pgfpathcurveto", () => {
			const c1 = this.transform(point())
			const c2 = this.transform(point())
			const q = this.transform(point())
			this.curvetoCanvas(c1, c2, q)
		})
		N("pgfpathclose", () => this.emitPath("closepath"))
		// sine and cosine quarter waves, relative to the current point (pgfcorepathconstruct)
		const wave = (c1: [number, number], c2: [number, number]) => () => {
			const v = point()
			const cp = e.newVar("cp")
			e.emit({ k: "query", name: cp, fn: "currentPoint" })
			const at = (fx: number, fy: number): Pt => {
				const d = this.transformVec({ x: op("*", fx, v.x), y: op("*", fy, v.y) })
				return { x: op("+", variable(`${cp}.x`), d.x), y: op("+", variable(`${cp}.y`), d.y) }
			}
			this.curvetoCanvas(at(...c1), at(...c2), at(1, 1))
		}
		N("pgfpathgrid", () => {
			const opt = e.readOptArg() ?? []
			e.pushToks([cs("pgf@pathgrid"), ch("{", CAT.bgroup), ...opt, ch("}", CAT.egroup)])
		})
		// two Bézier pieces with PGF's control points; both vectors are relative and untransformed
		N("pgfpathparabola", () => {
			const bend = point()
			const end = point()
			const piece = (v: Pt, c1: [number, number], c2: [number, number]) => {
				const cp = e.newVar("cp")
				e.emit({ k: "query", name: cp, fn: "currentPoint" })
				const at = (fx: number, fy: number): Pt => {
					const d = this.transformVec({ x: op("*", fx, v.x), y: op("*", fy, v.y) })
					return { x: op("+", variable(`${cp}.x`), d.x), y: op("+", variable(`${cp}.y`), d.y) }
				}
				this.curvetoCanvas(at(...c1), at(...c2), at(1, 1))
			}
			const nonzero = (v: Pt) => e.decide(op("||", op("!=", v.x, 0), op("!=", v.y, 0)))
			if (nonzero(bend)) piece(bend, [0.1125, 0.225], [0.5, 1])
			if (nonzero(end)) piece(end, [0.5, 0], [0.8875, 0.775])
		})
		// \pgfpointcurveattime{t}{p1}{c1}{c2}{p2} (de Casteljau, untransformed)
		N("pgfpointcurveattime", () => {
			const t = this.math(arg())
			const pts = [point(), point(), point(), point()]
			const lerp = (a: Pt, b: Pt): Pt => ({
				x: op("+", a.x, op("*", t, op("-", b.x, a.x))),
				y: op("+", a.y, op("*", t, op("-", b.y, a.y))),
			})
			let row = pts
			while (row.length > 1) row = row.slice(1).map((p, i) => lerp(row[i], p))
			this.setPoint(row[0])
		})
		N("pgfpathsine", wave([0.326, 0.512], [0.638, 1]))
		N("pgfpathcosine", wave([0.362, 0], [0.674, 0.488]))
		// the start point is known only at runtime: the runtime computes the arc
		N("pgfpatharcto", () => {
			const [rx, ry, phi, fA, fS] = [arg(), arg(), arg(), arg(), arg()].map((t) => this.math(t))
			const end = point()
			const m = this.cm()
			this.emitPath("arcTo", rx, ry, phi, fA, fS, end.x, end.y, m.a, m.b, m.c, m.d, m.tx, m.ty)
		})
		N("pgfpatharc", () => {
			const a = this.math(arg())
			const b = this.math(arg())
			const [rx, ry] = this.radii(arg())
			this.arc(a, b, rx, ry)
		})
		N("pgfpathrectangle", () => {
			const c = point()
			const s = point()
			this.rect(c, s)
		})
		N("pgfpathrectanglecorners", () => {
			const a = point()
			const b = point()
			this.rect(a, { x: op("-", b.x, a.x), y: op("-", b.y, a.y) })
		})
		N("pgfpathcircle", () => {
			const c = point()
			const r = this.math(arg())
			this.ellipse(c, { x: r, y: 0 }, { x: 0, y: r })
		})
		N("pgfpathellipse", () => {
			const c = point()
			const a = point()
			const b = point()
			this.ellipse(c, a, b)
		})

		// path use
		N("pgfusepath", () => {
			const words = splitTop(arg(), ",")
				.map((w) => toksToString(e.expandFully(trim(w))).trim())
				.filter((w) => w)
			this.usePath(words)
		})
		N("pgfusepathqstroke", () => this.usePath(["stroke"]))
		N("pgfusepathqfill", () => this.usePath(["fill"]))
		N("pgfusepathqfillstroke", () => this.usePath(["fill", "stroke"]))
		N("pgfusepathqclip", () => this.usePath(["clip"]))
		N("pgfusepathqdiscard", () => this.usePath(["discard"]))

		// graphic state
		N("pgfsetlinewidth", () => {
			const w = this.math(arg())
			this.set(this.r.lw, w, true)
			e.emit({ k: "call", fn: "setLineWidth", args: [w] })
		})
		const state = (name: string, fn: string, value: string) =>
			N(name, () => e.emit({ k: "call", fn, args: [value] }))
		state("pgfsetbuttcap", "setCap", "butt")
		state("pgfsetroundcap", "setCap", "round")
		state("pgfsetrectcap", "setCap", "rect")
		state("pgfsetmiterjoin", "setJoin", "miter")
		state("pgfsetroundjoin", "setJoin", "round")
		state("pgfsetbeveljoin", "setJoin", "bevel")
		state("pgfseteorule", "setFillRule", "evenodd")
		state("pgfsetnonzerorule", "setFillRule", "nonzero")
		N("pgfsetmiterlimit", () => e.emit({ k: "call", fn: "setMiterLimit", args: [this.math(arg())] }))
		N("pgfsetdash", () => {
			const pattern = arg()
			const phase = this.math(arg())
			// a dash option ({on}{off} as a string parameter): the runtime parses it
			const pv = e.expandToValue(pattern)
			if (typeof pv !== "string") return e.emit({ k: "call", fn: "setDashSpec", args: [phase, pv] })
			const values: V[] = []
			const items = splitGroups(pattern)
			for (const it of items) values.push(this.math(it))
			e.emit({ k: "call", fn: "setDash", args: [phase, ...values] })
		})
		const color = (name: string, fn: string) =>
			N(name, () => e.emit({ k: "call", fn, args: [e.expandToValue(arg())] }))
		color("pgfsetcolor", "setColor")
		// LaTeX's \color inside a shape sets the current color like \pgfsetcolor
		color("color", "setColor")
		color("pgfsetstrokecolor", "setStrokeColor")
		color("pgfsetfillcolor", "setFillColor")
		N("pgfsetfillopacity", () => e.emit({ k: "call", fn: "setFillOpacity", args: [this.math(arg())] }))
		N("pgfsetstrokeopacity", () => e.emit({ k: "call", fn: "setStrokeOpacity", args: [this.math(arg())] }))
		// the runtime rounds the corners; \pgfpathrectangle needs to know (like \ifpgf@arccorners)
		N("pgfsetcornersarced", () => {
			const p = point()
			const sharp = p.x === 0 && p.y === 0
			e.defMacro("ctz@arced", sharp ? [] : [ch("1")])
			e.emit({ k: "call", fn: "setCornersArced", args: [p.x, p.y] })
		})
		// Arrow tips and shortening are local to TeX groups, as in PGF, so they live in macros.
		// \pgfusepath passes them to the runtime, which draws the tips (see Runtime.usePath).
		N("pgfsetarrowsstart", () => e.defMacro("ctz@arrow@start", arg()))
		N("pgfsetarrowsend", () => e.defMacro("ctz@arrow@end", arg()))
		N("pgfsetarrows", () => {
			// "start-end"; the first top-level "-" separates them
			const t = e.expandFully(arg())
			const i = t.findIndex((x) => x.k === "ch" && x.c === "-")
			if (i < 0) throw new TexError(`\\pgfsetarrows without "-" at ${e.where()}`)
			e.defMacro("ctz@arrow@start", t.slice(0, i))
			e.defMacro("ctz@arrow@end", t.slice(i + 1))
		})
		N("pgfsetshortenstart", () => e.defMacro("ctz@shorten@start", valueToks(this.math(arg()), "pt")))
		N("pgfsetshortenend", () => e.defMacro("ctz@shorten@end", valueToks(this.math(arg()), "pt")))

		// scopes: like PGF, the line width is saved in a macro outside the group
		N("pgfscope", () => {
			e.defMacro("ctz@scope@lw", valueToks(this.get(this.r.lw), "pt"))
			e.emit({ k: "call", fn: "save", args: [] })
			e.beginGroup("native")
		})
		N("endpgfscope", () => {
			e.endGroup("native")
			const m = e.meaning("ctz@scope@lw")
			const lw = m && m.t === "macro" ? tokValue(m.body) : 0.4
			this.set(this.r.lw, lw, true)
			e.emit({ k: "call", fn: "restore", args: [] })
		})

		// transformations
		N("pgftransformshift", () => {
			const p = point()
			this.concat(1, 0, 0, 1, p.x, p.y)
		})
		N("pgftransformxshift", () => this.concat(1, 0, 0, 1, this.math(arg()), 0))
		N("pgftransformyshift", () => this.concat(1, 0, 0, 1, 0, this.math(arg())))
		N("pgftransformscale", () => {
			const s = this.math(arg())
			this.concat(s, 0, 0, s, 0, 0)
		})
		N("pgftransformxscale", () => this.concat(this.math(arg()), 0, 0, 1, 0, 0))
		N("pgftransformyscale", () => this.concat(1, 0, 0, this.math(arg()), 0, 0))
		N("pgftransformrotate", () => this.rotate(this.math(arg())))
		N("pgftransformcm", () => {
			const a = this.math(arg())
			const b = this.math(arg())
			const c = this.math(arg())
			const d = this.math(arg())
			const p = point()
			this.concat(a, b, c, d, p.x, p.y)
		})
		// the complete transformation, with the one that the node is drawn in (its rotation)
		N("pgfgettransformentries", () => {
			const l = this.cm()
			const [a, b, c, d] = this.outer
			const dot = (p: V, q: V, r: V, s: V) => op("+", op("*", p, q), op("*", r, s))
			const m = {
				a: dot(a, l.a, c, l.b),
				b: dot(b, l.a, d, l.b),
				c: dot(a, l.c, c, l.d),
				d: dot(b, l.c, d, l.d),
				tx: dot(a, l.tx, c, l.ty),
				ty: dot(b, l.tx, d, l.ty),
			}
			const vals = [m.a, m.b, m.c, m.d]
			for (const v of vals) e.setMeaningTok(arg()[0] as never, { t: "macro", params: [], body: valueToks(v, "") })
			for (const v of [m.tx, m.ty])
				e.setMeaningTok(arg()[0] as never, { t: "macro", params: [], body: valueToks(v, "pt") })
		})
		// the options in their order, as they change the transformation (/pgf/text in pgfcorescopes)
		N("pgftext", () => {
			const opt = e.readOptArg() ?? []
			const text = arg()
			e.beginGroup("native")
			let h = "center",
				v = "center"
			for (const item of splitTop(opt, ",")) {
				const t = trim(item)
				const eq = t.findIndex((x) => x.k === "ch" && x.c === "=")
				const key = toksToString(eq < 0 ? t : t.slice(0, eq)).trim()
				const value = eq < 0 ? [] : trim(t.slice(eq + 1))
				if (key === "left" || key === "right") h = key
				else if (key === "top" || key === "bottom" || key === "base") v = key
				else if (key === "at") {
					const p = this.evalPoint(value[0]?.k === "ch" && value[0].c === "{" ? value.slice(1, -1) : value)
					this.concat(1, 0, 0, 1, p.x, p.y)
				} else if (key === "x") this.concat(1, 0, 0, 1, this.math(value), 0)
				else if (key === "y") this.concat(1, 0, 0, 1, 0, this.math(value))
				else if (key === "rotate") this.rotate(this.math(value))
				else if (key && key !== "center") throw new TexError(`\\pgftext option ${key} at ${e.where()}`)
			}
			this.text(text, h, v)
			e.endGroup("native")
		})
		// \pgftransformlineattime{t}{a}{b}: move to the point at time t, optionally along the line
		N("pgftransformlineattime", () => {
			const t = this.math(arg())
			const a = point()
			const b = point()
			this.concat(
				1,
				0,
				0,
				1,
				op("+", a.x, op("*", t, op("-", b.x, a.x))),
				op("+", a.y, op("*", t, op("-", b.y, a.y)))
			)
			const flag = (name: string) => {
				const m = e.meaning(name)
				return m?.t === "prim" && m.name === "iftrue"
			}
			if (flag("ifpgfresetnontranslationattime")) this.resetNontranslations()
			if (flag("ifpgfslopedattime")) {
				let dx = op("-", b.x, a.x),
					dy = op("-", b.y, a.y)
				if (!flag("ifpgfallowupsidedownattime") && e.decide(op("<", dx, 0))) {
					dx = op("neg", dx)
					dy = op("neg", dy)
				}
				const ang = op("atan2", dy, dx)
				const c = op("cos", ang),
					s = op("sin", ang)
				this.concat(c, s, op("neg", s), c, 0, 0)
			}
		})
		N("pgftransformresetnontranslations", () => this.resetNontranslations())
		N("pgftransformationadjustments", () => {
			// of the transformed unit vectors; the size of the node is only known at runtime
			const h = this.transformVec({ x: 1, y: 0 })
			const v = this.transformVec({ x: 0, y: 1 })
			e.defMacro("pgfhorizontaltransformationadjustment", [{ k: "sym", v: op("adjust", h.x, h.y) }])
			e.defMacro("pgfverticaltransformationadjustment", [{ k: "sym", v: op("adjust", v.x, v.y) }])
		})
	}

	/**
	 * Replaces CircuiTikZ's \pgf@circ@find@linescale (after loading): how much a line width in coordinates has to change,
	 * since it doesn't scale with the node. The app exports `transform shape`, so it is always active.
	 */
	installLineScale(): void {
		const name = "pgf@circ@find@linescale"
		if (!this.e.isDefined(name)) throw new TexError(`\\${name} is not defined (CircuiTikZ changed?)`)
		this.e.defineNative(name, () => {
			const h = this.transformVec({ x: 1, y: 0 })
			const v = this.transformVec({ x: 0, y: 1 })
			const determinant = op("-", op("*", h.x, v.y), op("*", h.y, v.x))
			this.e.defMacro("@@factor", [{ k: "sym", v: op("linescale", determinant) }])
		})
	}

	private usePath(words: string[]): void {
		const flags = new Set<string>()
		for (const w of words) {
			if (w === "draw" || w === "stroke") flags.add("stroke")
			else if (w === "fill") flags.add("fill")
			else if (w === "clip") flags.add("clip")
			else if (w === "discard") flags.add("discard")
			else if (w === "use as bounding box") flags.add("bbox")
			else this.e.log.push(`ignored path option ${w}`)
		}
		const mode = [...flags].sort().join(",")
		const e = this.e
		const macro = (name: string): Tok[] => (e.isDefined(name) ? [cs(name)] : [])
		const tip = (name: string) => {
			const v = e.expandToValue(macro(name))
			return typeof v === "string" ? v.trim() : v
		}
		const shorten = (name: string) => (e.isDefined(name) ? this.math([cs(name)]) : 0)
		const start = tip("ctz@arrow@start"),
			end = tip("ctz@arrow@end")
		const s1 = shorten("ctz@shorten@start"),
			s2 = shorten("ctz@shorten@end")
		if (flags.has("stroke") && (start !== "" || end !== "" || s1 !== 0 || s2 !== 0))
			e.emit({ k: "call", fn: "usePath", args: [mode, start, end, s1, s2] })
		else e.emit({ k: "call", fn: "usePath", args: [mode] })
	}

	/** "r" or "rx and ry" (as in \pgfpatharc and \pgfpointpolar). */
	private radii(toks: Tok[]): [V, V] {
		const parts = splitAnd(toks)
		const r1 = this.math(parts[0])
		const r2 = parts.length > 1 ? this.math(parts[1]) : r1
		return [r1, r2]
	}

	/** Ellipse as four Bézier quarters, like PGF's \pgfpathellipse. */
	private ellipse(c: Pt, a: Pt, b: Pt): void {
		const k = 0.55228475
		const at = (u: number, v: number): Pt => ({
			x: op("+", c.x, op("+", op("*", a.x, u), op("*", b.x, v))),
			y: op("+", c.y, op("+", op("*", a.y, u), op("*", b.y, v))),
		})
		this.moveto(at(1, 0))
		const quarter = (p1: [number, number], p2: [number, number], q: [number, number]) =>
			this.curvetoCanvas(this.transform(at(...p1)), this.transform(at(...p2)), this.transform(at(...q)))
		quarter([1, k], [k, 1], [0, 1])
		quarter([-k, 1], [-1, k], [-1, 0])
		quarter([-1, -k], [-k, -1], [0, -1])
		quarter([k, -1], [1, -k], [1, 0])
		this.emitPath("closepath")
		// like PGF, the current point ends at the center
		this.moveto(c)
	}
}

/** cos and sin in degrees, exact at multiples of 90° (so the generated code has no 6e-17 terms) */
function cosd(deg: number): number {
	return sind(deg + 90)
}
function sind(deg: number): number {
	const d = ((deg % 360) + 360) % 360
	if (d % 90 === 0) return [0, 1, 0, -1][d / 90]
	return Math.sin((d * Math.PI) / 180)
}

function tokValue(t: Tok[]): V {
	const s = t.find((x) => x.k === "sym")
	if (s && s.k === "sym") return s.v
	return parseFloat(toksToString(t))
}

/** Split "a and b" at the keyword `and` (outside braces). */
function splitAnd(t: Tok[]): Tok[][] {
	const s = t.map((x) => (x.k === "ch" ? x.c : "\0")).join("")
	const m = /(^|[^A-Za-z])and([^A-Za-z]|$)/.exec(s)
	if (!m) return [t]
	const i = m.index + m[1].length
	return [t.slice(0, i), t.slice(i + 3)]
}

/** {a}{b}{c} -> [[a],[b],[c]] */
function splitGroups(t: Tok[]): Tok[][] {
	const out: Tok[][] = []
	let depth = 0
	let cur: Tok[] = []
	for (const x of t) {
		if (x.k === "ch" && x.cat === CAT.bgroup) {
			if (depth++ === 0) {
				cur = []
				continue
			}
		} else if (x.k === "ch" && x.cat === CAT.egroup) {
			if (--depth === 0) {
				out.push(cur)
				continue
			}
		}
		if (depth > 0) cur.push(x)
		else if (!isSpace(x)) out.push([x])
	}
	return out
}

export { cs }
