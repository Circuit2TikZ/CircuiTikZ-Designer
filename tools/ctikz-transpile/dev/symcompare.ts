// usage: [GEN=out-free/survey.ts] [ONLY=regex] [VERBOSE=1] node dev/symcompare.ts
// Compares tools/symbol-convert/symbols.svg (symbol-convert: lualatex + dvisvgm + svgo) with the generated
// code: each variant's shape and options are drawn by the generated draw function, and both
// drawings are compared as geometry (svgo rewrites the path data, so the text can't be compared).
// The distance is the largest from a point of either drawing to the other one, in px.
// Needs a generated file with all shapes, all options free (survey.ts with FREE=all), and the
// option table (node src/options.ts).
// symbols.svg is not ground truth (the LaTeX oracle is), it has known inaccuracies that stay unfixed,
// as the generated code replaces symbol-convert:
// - waves, harmonics: svgo keeps a transform on the root group (clip path), the converter reads its
//   marker lines without it, so x/y, pins and textpos are in pt with y up (handled below);
// - grounds, inputarrow: svgo rounds the marker lines' shared origin differently, which the
//   converter's tolerance (1e-6) doesn't merge: the origin is a marker end, 0.054 px off.
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { applyOptions, type OptionTable } from "../../../src/scripts/ctikz/optstore.ts"
import { Runtime } from "../../../src/scripts/ctikz/runtime.ts"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "../../..")
const genFile = join(here, "..", process.env.GEN ?? "out-free/survey.ts")
const gen = (await import(pathToFileURL(genFile).href)) as Record<string, unknown>
const table = JSON.parse(readFileSync(join(here, "../out-opt/options.json"), "utf8")) as OptionTable
const svg = readFileSync(join(root, "tools/symbol-convert/symbols.svg"), "utf8")
/** symbol-convert's unit: CSS px per TeX pt */
const PX = 96 / 72.27
// path components that symbol-convert draws with a wire from anchor b to a ("stroke": true)
const pathsJson = readFileSync(join(root, "tools/symbol-convert/paths.jsonc"), "utf8")
	// comments outside strings (the file has no "//" inside strings)
	.replace(/\/\/.*$/gm, "")
	.replace(/,(\s*[}\]])/g, "$1")
const strokeDraw = new Set<string>()
for (const g of JSON.parse(pathsJson).paths ?? JSON.parse(pathsJson)) if (g.stroke) strokeDraw.add(g.drawName)

type Pt = [number, number]
type Seg = [Pt, Pt]

// ---- the SVG side: <symbol> elements, with nested <g transform> and path data
const symbols = new Map<string, string>()
for (const m of svg.matchAll(/<symbol [^>]*?\bid="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)) symbols.set(m[1], m[2])

type Mat = [number, number, number, number, number, number]
const mul = (a: Mat, b: Mat): Mat => [
	a[0] * b[0] + a[2] * b[1],
	a[1] * b[0] + a[3] * b[1],
	a[0] * b[2] + a[2] * b[3],
	a[1] * b[2] + a[3] * b[3],
	a[0] * b[4] + a[2] * b[5] + a[4],
	a[1] * b[4] + a[3] * b[5] + a[5],
]
function parseTransform(t: string | undefined): Mat {
	let m: Mat = [1, 0, 0, 1, 0, 0]
	for (const [, f, args] of (t ?? "").matchAll(/(\w+)\(([^)]*)\)/g)) {
		const a = args
			.split(/[\s,]+/)
			.filter(Boolean)
			.map(Number)
		let n: Mat
		if (f === "translate") n = [1, 0, 0, 1, a[0], a[1] ?? 0]
		else if (f === "scale") n = [a[0], 0, 0, a[1] ?? a[0], 0, 0]
		else if (f === "matrix") n = a as Mat
		else if (f === "rotate") {
			const r = (a[0] * Math.PI) / 180
			const [c, s] = [Math.cos(r), Math.sin(r)]
			n = [c, s, -s, c, 0, 0]
			if (a.length === 3) n = mul(mul([1, 0, 0, 1, a[1], a[2]], n), [1, 0, 0, 1, -a[1], -a[2]])
		} else throw new Error(`transform ${f}`)
		m = mul(m, n)
	}
	return m
}
const apply = (m: Mat, [x, y]: Pt): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

/** Flatten SVG path data to segments (curves and arcs into 24 pieces). */
function pathSegs(d: string, m: Mat, out: Seg[]): void {
	const toks = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g) ?? []
	let i = 0,
		cmd = ""
	let cur: Pt = [0, 0],
		start: Pt = [0, 0],
		lastCtrl: Pt | undefined,
		lastCmd = ""
	const num = () => Number(toks[i++])
	const line = (p: Pt) => {
		out.push([apply(m, cur), apply(m, p)])
		cur = p
	}
	const curve = (pts: Pt[]) => {
		const [p0, ...rest] = [cur, ...pts]
		let prev = p0
		for (let k = 1; k <= 24; k++) {
			const t = k / 24
			const p: Pt =
				rest.length === 3 ?
					([0, 1].map(
						(j) =>
							(1 - t) ** 3 * p0[j] +
							3 * (1 - t) ** 2 * t * rest[0][j] +
							3 * (1 - t) * t ** 2 * rest[1][j] +
							t ** 3 * rest[2][j]
					) as Pt)
				:	([0, 1].map((j) => (1 - t) ** 2 * p0[j] + 2 * (1 - t) * t * rest[0][j] + t ** 2 * rest[1][j]) as Pt)
			out.push([apply(m, prev), apply(m, p)])
			prev = p
		}
		cur = rest[rest.length - 1]
	}
	const arc = (rx: number, ry: number, phi: number, large: number, sweep: number, end: Pt) => {
		// SVG arc implementation notes F.6.5
		const r = (phi * Math.PI) / 180
		const [c, s] = [Math.cos(r), Math.sin(r)]
		const dx = (cur[0] - end[0]) / 2,
			dy = (cur[1] - end[1]) / 2
		const x1 = c * dx + s * dy,
			y1 = -s * dx + c * dy
		rx = Math.abs(rx)
		ry = Math.abs(ry)
		const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
		if (lam > 1) {
			rx *= Math.sqrt(lam)
			ry *= Math.sqrt(lam)
		}
		const num2 = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
		const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num2 / (rx * rx * y1 * y1 + ry * ry * x1 * x1)))
		const cx1 = (k * rx * y1) / ry,
			cy1 = (-k * ry * x1) / rx
		const cx = c * cx1 - s * cy1 + (cur[0] + end[0]) / 2,
			cy = s * cx1 + c * cy1 + (cur[1] + end[1]) / 2
		const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
		const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
		let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
		if (!sweep && dt > 0) dt -= 2 * Math.PI
		if (sweep && dt < 0) dt += 2 * Math.PI
		let prev = cur
		for (let j = 1; j <= 24; j++) {
			const t = t1 + (dt * j) / 24
			const p: Pt =
				j === 24 ? end : (
					[cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c]
				)
			out.push([apply(m, prev), apply(m, p)])
			prev = p
		}
		cur = end
	}
	while (i < toks.length) {
		if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++]
		const rel = cmd === cmd.toLowerCase()
		const o: Pt = rel ? cur : [0, 0]
		const P = (): Pt => {
			const x = num()
			return [x + o[0], num() + o[1]]
		}
		const C = cmd.toUpperCase()
		if (C === "M") {
			cur = start = P()
			cmd = rel ? "l" : "L"
		} else if (C === "L") line(P())
		else if (C === "H") line([num() + (rel ? cur[0] : 0), cur[1]])
		else if (C === "V") line([cur[0], num() + (rel ? cur[1] : 0)])
		else if (C === "Z") {
			line(start)
		} else if (C === "C") {
			const a = P(),
				b = P(),
				e = P()
			curve([a, b, e])
			lastCtrl = b
		} else if (C === "S") {
			const a: Pt = /[CS]/i.test(lastCmd) && lastCtrl ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur
			const b = P(),
				e = P()
			curve([a, b, e])
			lastCtrl = b
		} else if (C === "Q") {
			const a = P(),
				e = P()
			curve([a, e])
			lastCtrl = a
		} else if (C === "T") {
			const a: Pt = /[QT]/i.test(lastCmd) && lastCtrl ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur
			const e = P()
			curve([a, e])
			lastCtrl = a
		} else if (C === "A") {
			const rx = num(),
				ry = num(),
				phi = num(),
				large = num(),
				sweep = num()
			arc(rx, ry, phi, large, sweep, P())
		} else throw new Error(`path command ${cmd}`)
		lastCmd = C
		if (C === "Z") cmd = ""
	}
}

/** The segments of a symbol, and whether it has text (glyphs as <use>). */
function symbolSegs(body: string): { segs: Seg[]; text: boolean } {
	// per open <g>: its transform and the segments of its own paths. A group with glyphs (<use>) is
	// a text box: its paths are TeX rules (\overline, fraction bars), text and not shape geometry
	type Frame = { m: Mat; segs: Seg[]; glyphs: boolean; fill?: string; stroke?: string }
	const stack: Frame[] = [{ m: [1, 0, 0, 1, 0, 0], segs: [], glyphs: false }]
	const attr = (attrs: string, a: string) => new RegExp(`\\s${a}="([^"]*)"`).exec(attrs)?.[1]
	const top = () => stack[stack.length - 1]
	let text = false
	let skip = 0 // inside <defs> or <clipPath>
	for (const m of body.matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)) {
		const [, close, tag, attrs, self] = m
		if (tag === "defs" || tag === "clipPath") {
			if (close) skip--
			else if (!self) skip++
			continue
		}
		if (skip) continue
		const tf = /transform="([^"]*)"/.exec(attrs)?.[1]
		if (tag === "g") {
			if (close) {
				const f = stack.pop()!
				if (!f.glyphs) top().segs.push(...f.segs)
			} else if (!self)
				stack.push({
					m: mul(top().m, parseTransform(tf)),
					segs: [],
					glyphs: false,
					fill: attr(attrs, "fill") ?? top().fill,
					stroke: attr(attrs, "stroke") ?? top().stroke,
				})
		} else if (tag === "path" && !close) {
			// a fill area that symbol-convert adds for CTD's fill color (add_default_fill): not drawn
			// by CircuiTikZ at the default fill
			if (
				(attr(attrs, "stroke") ?? top().stroke) === "none" &&
				(attr(attrs, "fill") ?? top().fill) === "var(--fill-color, none)"
			)
				continue
			const d = /\sd="([^"]*)"/.exec(attrs)?.[1]
			if (d) pathSegs(d, mul(top().m, parseTransform(tf)), top().segs)
		} else if (tag === "use") {
			text = true
			// a single glyph with its own transform (no group of its own) doesn't make a text box
			if (!tf) top().glyphs = true
		}
	}
	return { segs: stack[0].segs, text }
}

// ---- the generated side: ops in pt (y up) to segments in the symbol's px (y down)
function genSegs(ops: { op: string; p?: number[]; mode?: string }[], ox: number, oy: number): Seg[] {
	const tr = (x: number, y: number): Pt => [ox + x * PX, oy - y * PX]
	const segs: Seg[] = []
	let path: Seg[] = []
	let cur: Pt = [0, 0],
		start: Pt = [0, 0],
		open = false // a current point exists
	for (const o of ops) {
		if (o.op === "M") {
			cur = start = tr(o.p![0], o.p![1])
			open = true
		} else if (o.op === "L") {
			// a lineto without a current point (qgenerator: after \pgfusepath) starts the path, as
			// in dvisvgm
			const p = tr(o.p![0], o.p![1])
			if (open) path.push([cur, p])
			else start = p
			cur = p
			open = true
		} else if (o.op === "C") {
			const [a, b, e] = [tr(o.p![0], o.p![1]), tr(o.p![2], o.p![3]), tr(o.p![4], o.p![5])]
			let prev = cur
			for (let k = 1; k <= 24; k++) {
				const t = k / 24
				const p = [0, 1].map(
					(j) =>
						(1 - t) ** 3 * cur[j] +
						3 * (1 - t) ** 2 * t * a[j] +
						3 * (1 - t) * t ** 2 * b[j] +
						t ** 3 * e[j]
				) as Pt
				path.push([prev, p])
				prev = p
			}
			cur = e
		} else if (o.op === "Z") {
			path.push([cur, start])
			cur = start
		} else if (o.op === "use") {
			if (/stroke|fill/.test(o.mode ?? "")) segs.push(...path)
			path = []
			open = false
		}
	}
	return segs
}

// ---- distance: the largest distance from a point of one drawing to the other drawing
function distToSeg(p: Pt, [a, b]: Seg): number {
	const dx = b[0] - a[0],
		dy = b[1] - a[1]
	const l = dx * dx + dy * dy
	const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0
	return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}
function oneWay(from: Seg[], to: Seg[]): { d: number; at: Pt } {
	// grid of the target segments, 4 px cells
	const C = 4
	const grid = new Map<string, Seg[]>()
	for (const s of to) {
		const [x0, x1] = [Math.min(s[0][0], s[1][0]), Math.max(s[0][0], s[1][0])]
		const [y0, y1] = [Math.min(s[0][1], s[1][1]), Math.max(s[0][1], s[1][1])]
		for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++)
			for (let gy = Math.floor(y0 / C); gy <= Math.floor(y1 / C); gy++) {
				const k = `${gx},${gy}`
				grid.set(k, [...(grid.get(k) ?? []), s])
			}
	}
	let worst = { d: 0, at: [0, 0] as Pt }
	for (const s of from) {
		const n = Math.max(1, Math.ceil(Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]) / 0.5))
		for (let k = 0; k <= n; k++) {
			const p: Pt = [s[0][0] + ((s[1][0] - s[0][0]) * k) / n, s[0][1] + ((s[1][1] - s[0][1]) * k) / n]
			let best = Infinity
			const [gx, gy] = [Math.floor(p[0] / C), Math.floor(p[1] / C)]
			for (let r = 0; r < 64 && best > (r - 1) * C; r++) {
				for (let ix = gx - r; ix <= gx + r; ix++)
					for (let iy = gy - r; iy <= gy + r; iy++) {
						if (Math.max(Math.abs(ix - gx), Math.abs(iy - gy)) !== r) continue
						for (const t of grid.get(`${ix},${iy}`) ?? []) best = Math.min(best, distToSeg(p, t))
					}
			}
			if (best > worst.d) worst = { d: best, at: p }
		}
	}
	return worst
}

// ---- the variants
// the package option european (circuitikz.sty)
const EUROPEAN =
	"voltage=european, current=european, inductor=european, resistor=european, logic ports=european, gas filled surge arrester choice=european"
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : undefined
const results: { id: string; d: number; note: string }[] = []
const skipped = new Map<string, string[]>()
const skip = (why: string, id: string) => skipped.set(why, [...(skipped.get(why) ?? []), id])
for (const comp of svg.matchAll(/<component ([^>]*)>([\s\S]*?)<\/component>/g)) {
	const attr = (a: string) => new RegExp(`\\b${a}="([^"]*)"`).exec(comp[1])?.[1]
	let shape = attr("shape") ?? attr("tikz")!
	const isPath = attr("type") === "path"
	// a TikZ style over a shape (GaN hemt = hemt + options, flipflop D = flipflop + labels): the
	// style is applied as the first option; its labels (`other`) are text, which isn't compared
	let style: string | undefined
	const styleTikz = table.handlers[`/tikz/${shape}`]?.tikz
	if (!gen[`${shape.replace(/[^A-Za-z0-9]/g, "_")}_draw`] && styleTikz?.length === 1) {
		style = shape
		shape = styleTikz[0].slice("/tikz/".length)
	}
	const id = shape.replace(/[^A-Za-z0-9]/g, "_")
	for (const v of comp[2].matchAll(/<variant ([^>]*?)(?:\/>|>([\s\S]*?)<\/variant>)/g)) {
		const va = (a: string) => new RegExp(`\\b${a}="([^"]*)"`).exec(v[1])?.[1]
		const sym = va("for")!
		if (only && !only.test(sym)) continue
		const draw = gen[`${id}_draw`] as ((rt: Runtime, p: Record<string, unknown>) => void) | undefined
		if (!draw) {
			skip("shape not generated", sym)
			continue
		}
		// path components: the options are \ctikzset keys, as symbol-convert passes them
		const opts = [...(v[2] ?? "").matchAll(/<option name="([^"]*)"\/>/g)].map((m) =>
			isPath ? `circuitikz/${m[1]}` : m[1]
		)
		const p: Record<string, unknown> = { ...(gen.DEFAULTS as object), ...((gen[`${id}_defaults`] as object) ?? {}) }
		// symbol-convert's stencils load \usepackage[european]{circuitikz}
		applyOptions(p, EUROPEAN, table, "/tikz/circuitikz")
		let res
		try {
			res = applyOptions(p, [...(style ? [style] : []), ...opts].join(", "), table)
			res.ignored = res.ignored.filter((k) => k !== `/tikz/${style}`)
		} catch (err) {
			skip(`option: ${(err as Error).message.slice(0, 60)}`, sym)
			continue
		}
		if (res.unknown.length || res.ignored.length) {
			skip(`option not modelled: ${[...res.unknown, ...res.ignored].join(", ")}`, sym)
			continue
		}
		const rt = new Runtime(0.4)
		try {
			draw(rt, p)
		} catch (err) {
			skip(`draw: ${(err as Error).message.slice(0, 60)}`, sym)
			continue
		}
		const body = symbols.get(sym) ?? ""
		const { segs, text } = symbolSegs(body)
		// symbol-convert omits x/y when they are 0. When svgo keeps a transform on the root group
		// (waves, harmonics: it can't move it into the clip path), the converter reads its marker
		// lines without that transform, so x/y (and the pins) are in pt with y up: transform them
		let [ox, oy] = [Number(va("x") ?? 0), Number(va("y") ?? 0)]
		const rootTf = /^\s*<g [^>]*\btransform="([^"]*)"/.exec(body)?.[1]
		if (rootTf) [ox, oy] = apply(parseTransform(rootTf), [ox, oy])
		const mine = genSegs(rt.ops as never, ox, oy)
		if (isPath && strokeDraw.has(attr("tikz")!)) {
			const anchor = gen[`${id}_anchor`] as (rt: Runtime, p: unknown, n: string) => { x: number; y: number }
			const [b, a] = [anchor(new Runtime(), p, "b"), anchor(new Runtime(), p, "a")]
			mine.push([
				[ox + b.x * PX, oy - b.y * PX],
				[ox + a.x * PX, oy - a.y * PX],
			])
		}
		if (!segs.length || !mine.length) {
			skip("empty drawing", sym)
			continue
		}
		// zero-length segments are invisible with butt caps, and svgo drops them
		const visible = (x: Seg[]) => x.filter(([p, q]) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6)
		const a = oneWay(visible(mine), visible(segs)),
			b = oneWay(visible(segs), visible(mine))
		const worst = a.d > b.d ? { ...a, side: "generated" } : { ...b, side: "symbols.svg" }
		results.push({
			id: sym,
			d: worst.d,
			note: `${worst.side} at ${worst.at.map((x) => x.toFixed(2)).join(",")}${text ? " (has text)" : ""} [${opts.join(", ")}]`,
		})
	}
}
results.sort((a, b) => b.d - a.d)
const bands = [0.01, 0.05, 0.5, 2, Infinity]
let lo = 0
for (const hi of bands) {
	const n = results.filter((r) => r.d >= lo && r.d < hi).length
	console.log(`distance ${lo}–${hi} px: ${n}`)
	lo = hi
}
console.log(`${results.length} variants compared`)
for (const [why, ids] of [...skipped].sort((a, b) => b[1].length - a[1].length))
	console.log(`  skipped ${ids.length} × ${why}: ${ids.slice(0, 4).join(", ")}`)
for (const r of results.slice(0, Number(process.env.TOP ?? 25)))
	if (r.d >= 0.05) console.log(`${r.d.toFixed(3)} ${r.id}: ${r.note}`)
