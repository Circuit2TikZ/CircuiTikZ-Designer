// SVG output of the runtime (hand-written): turns drawing operations (pt, y up) into path elements
// (CSS px, y down, the node's origin at 0,0).
import { toRgb } from "./color.ts"
import type { PathOp, Point } from "./runtime.ts"

/** CSS px per TeX pt */
export const PX = 96 / 72.27

export interface SvgElement {
	/** a clip path is for <defs>; it contains one path */
	tag: "path" | "clipPath"
	attrs: Record<string, string>
	children?: SvgElement[]
}

export interface Bounds {
	x1: number
	y1: number
	x2: number
	y2: number
}

/** CSS colors for the colors that follow the component or the theme (see Style in runtime.ts) */
export interface Palette {
	/** `.` */
	current: string
	initial: string
	document: string
	black: string
	white: string
}

const round = (n: number): string => String(Math.round(n * 1e4) / 1e4 || 0)

function cssColor(c: string, palette: Palette): string {
	if (c === ".") return palette.current
	if (c === "initial" || c === "document" || c === "black" || c === "white") return palette[c]
	if (c.startsWith("var(")) return c
	return `rgb(${toRgb(c, [0, 0, 0])
		.map((x) => Math.round(x * 255))
		.join(",")})`
}

/** The extent of a cubic curve in one coordinate: its ends and the zeros of its derivative. */
function curveExtent(a: number, b: number, c: number, d: number): number[] {
	const out = [a, d]
	const qa = -a + 3 * b - 3 * c + d,
		qb = 2 * (a - 2 * b + c),
		qc = b - a
	const roots: number[] = []
	if (Math.abs(qa) < 1e-9) {
		if (qb !== 0) roots.push(-qc / qb)
	} else {
		const disc = qb * qb - 4 * qa * qc
		if (disc >= 0) for (const s of [-1, 1]) roots.push((-qb + s * Math.sqrt(disc)) / (2 * qa))
	}
	for (const t of roots)
		if (t > 0 && t < 1) {
			const u = 1 - t
			out.push(u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d)
		}
	return out
}

/** The current point and the points of an operation in px with y down; a line without a current point is a move. */
function walk(ops: PathOp[], visit: (o: PathOp, i: number, cmd: string, p: number[], cur: Point) => void): void {
	let cur: Point = { x: 0, y: 0 }
	let start = cur
	let open = false
	ops.forEach((o, i) => {
		if (o.op === "use" || o.op === "Z") {
			visit(o, i, o.op, [], cur)
			if (o.op === "Z") cur = start
			else open = false
			return
		}
		const p = o.p.map((v, j) => (j % 2 ? -v * PX : v * PX))
		// after \pgfusepath without a moveto, e.g. in qgenerator
		const cmd = o.op === "L" && !open ? "M" : o.op
		visit(o, i, cmd, p, cur)
		open = true
		cur = { x: p[p.length - 2], y: p[p.length - 1] }
		if (cmd === "M") start = cur
	})
}

const emptyBounds = (): Bounds => ({ x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity })

/** Whether a point is inside a polygon: a ray from it crosses the outline an odd number of times */
function isInside({ x, y }: Point, polygon: Point[]): boolean {
	let inside = false
	polygon.forEach((a, i) => {
		const b = polygon[(i + 1) % polygon.length]
		if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) inside = !inside
	})
	return inside
}

/** Points along a line (two points) or a cubic curve (four points), close enough for a box */
function samples(points: Point[]): Point[] {
	const [a, b, c, d] = points.length === 4 ? points : [points[0], points[0], points[1], points[1]]
	return Array.from({ length: 101 }, (_, i) => {
		const [t, u] = [i / 100, 1 - i / 100]
		const at = (k: "x" | "y") => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]
		return { x: at("x"), y: at("y") }
	})
}

/** The box of the visible path geometry in px, without the line widths (like getBBox), and the widest line. */
export function measure(ops: PathOp[]): { bounds: Bounds; maxStroke: number } {
	const all = emptyBounds()
	let path = emptyBounds()
	// the area which each clip leaves visible
	const clips = new Map<number, Bounds>()
	// the outlines of the clips with only straight lines, with the ones they are in. The box of a triangle is much larger
	// than what it leaves visible of the arcs of an antenna.
	const polygons = new Map<number, Point[][]>()
	let lines: Point[][] = []
	let outline: Point[] | undefined = []
	let maxStroke = 0
	const extend = (b: Bounds, xs: number[], ys: number[]) => {
		for (const x of xs) {
			b.x1 = Math.min(b.x1, x)
			b.x2 = Math.max(b.x2, x)
		}
		for (const y of ys) {
			b.y1 = Math.min(b.y1, y)
			b.y2 = Math.max(b.y2, y)
		}
	}
	walk(ops, (o, i, cmd, p, cur) => {
		if (cmd === "L" || cmd === "C") {
			const points = [cur]
			for (let j = 0; j < p.length; j += 2) points.push({ x: p[j], y: p[j + 1] })
			lines.push(points)
			if (cmd === "L") outline?.push(points[1])
			else outline = undefined
		} else if (cmd === "M") {
			// a polygon has one part
			outline = outline?.length === 0 ? [{ x: p[0], y: p[1] }] : undefined
		}
		if (cmd === "L") extend(path, [cur.x, p[0]], [cur.y, p[1]])
		else if (cmd === "C") extend(path, curveExtent(cur.x, p[0], p[2], p[4]), curveExtent(cur.y, p[1], p[3], p[5]))
		else if (o.op === "use") {
			const outer = clips.get(o.clip[o.clip.length - 1])
			const around = polygons.get(o.clip[o.clip.length - 1]) ?? []
			if (around.length > 0 && o.mode === "stroke") {
				const visible = lines.flatMap(samples).filter((point) => around.every((area) => isInside(point, area)))
				path = emptyBounds()
				extend(
					path,
					visible.map((point) => point.x),
					visible.map((point) => point.y)
				)
			}
			if (outer) {
				path.x1 = Math.max(path.x1, outer.x1)
				path.y1 = Math.max(path.y1, outer.y1)
				path.x2 = Math.min(path.x2, outer.x2)
				path.y2 = Math.min(path.y2, outer.y2)
			}
			if (o.mode.includes("clip")) {
				clips.set(i, path)
				polygons.set(i, outline && outline.length > 2 ? [...around, outline] : around)
			}
			if (o.mode !== "clip" && path.x1 <= path.x2 && path.y1 <= path.y2) {
				extend(all, [path.x1, path.x2], [path.y1, path.y2])
				if (o.mode.includes("stroke")) maxStroke = Math.max(maxStroke, o.lw * PX)
			}
			path = emptyBounds()
			lines = []
			outline = []
		}
	})
	return { bounds: all.x1 <= all.x2 ? all : { x1: 0, y1: 0, x2: 0, y2: 0 }, maxStroke }
}

/**
 * @param origin where the node's origin goes, in px
 * @param idPrefix the clip paths get the ids `<idPrefix>0`, `<idPrefix>1`, …: it must be unique in the document
 */
export function toSvg(ops: PathOp[], palette: Palette, origin: Point, idPrefix: string): SvgElement[] {
	const elements: SvgElement[] = []
	const clipIds = new Map<number, string>()
	let d = ""
	walk(ops, (o, i, cmd, p) => {
		if (o.op !== "use") {
			d += cmd + p.map((v, j) => round(v + (j % 2 ? origin.y : origin.x))).join(" ")
			return
		}
		const modes = o.mode.split(",")
		// nested clips: each clip path is itself clipped by the one before
		const outer: Record<string, string> =
			o.clip.length ? { "clip-path": `url(#${clipIds.get(o.clip[o.clip.length - 1])})` } : {}
		if (modes.includes("fill") || modes.includes("stroke")) {
			const attrs: Record<string, string> = { d, fill: "none", ...outer }
			if (modes.includes("fill")) {
				attrs.fill = cssColor(o.fill, palette)
				if (o.fillOpacity !== 1) attrs["fill-opacity"] = round(o.fillOpacity)
				if (o.evenodd) attrs["fill-rule"] = "evenodd"
			}
			if (modes.includes("stroke")) {
				attrs.stroke = cssColor(o.stroke, palette)
				attrs["stroke-width"] = round(o.lw * PX)
				if (o.strokeOpacity !== 1) attrs["stroke-opacity"] = round(o.strokeOpacity)
				if (o.cap !== "butt") attrs["stroke-linecap"] = o.cap === "rect" ? "square" : o.cap
				if (o.join !== "miter") attrs["stroke-linejoin"] = o.join
				else attrs["stroke-miterlimit"] = round(o.miter)
				if (o.dash.length) attrs["stroke-dasharray"] = o.dash.map((x) => round(x * PX)).join(" ")
				if (o.dash.length && o.dashPhase) attrs["stroke-dashoffset"] = round(o.dashPhase * PX)
			}
			elements.push({ tag: "path", attrs })
		}
		if (modes.includes("clip")) {
			const id = `${idPrefix}${clipIds.size}`
			clipIds.set(i, id)
			elements.push({
				tag: "clipPath",
				attrs: { id, ...outer },
				children: [{ tag: "path", attrs: { d, ...(o.evenodd ? { "clip-rule": "evenodd" } : {}) } }],
			})
		}
		d = ""
	})
	return elements
}
