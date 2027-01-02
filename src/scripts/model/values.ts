// The values components consist of: points, lengths and matrices as plain data. The calculations are the ones of svg.js,
// in the same order, so the last digits in exported files are the same, too.

export interface Vector {
	readonly x: number
	readonly y: number
}

export type Unit = "px" | "in" | "cm" | "mm" | "pt" | "pc"

/** A number with a unit, "0.12cm" in save files. Without a unit it is in px. */
export interface Length {
	readonly value: number
	readonly unit: Unit | ""
}

/** How much one of the first unit is in the second. pt are the ones of CSS: 72 in an inch. */
export const UNIT_FACTORS: Record<Unit, Record<Unit, number>> = {
	px: { px: 1, in: 1 / 96, cm: 127 / 4800, mm: 127 / 480, pt: 3 / 4, pc: 1 / 16 },
	in: { px: 96, in: 1, cm: 2.54, mm: 25.4, pt: 72, pc: 6 },
	cm: { px: 4800 / 127, in: 50 / 127, cm: 1, mm: 10, pt: 3600 / 127, pc: 300 / 127 },
	mm: { px: 480 / 127, in: 5 / 127, cm: 0.1, mm: 1, pt: 360 / 127, pc: 30 / 127 },
	pt: { px: 4 / 3, in: 1 / 72, cm: 127 / 3600, mm: 127 / 360, pt: 1, pc: 1 / 12 },
	pc: { px: 16, in: 1 / 6, cm: 127 / 300, mm: 127 / 30, pt: 12, pc: 1 },
}

/** Of two units, the one that comes first here is used for the result */
export const UNIT_PRIORITY: Unit[] = ["px", "in", "pt", "pc", "cm", "mm"]

export const length = (value: number, unit: Unit | ""): Length => ({ value, unit })

/** A length in another unit, as a number */
export function inUnit({ value, unit }: Length, target: Unit): number {
	return value * UNIT_FACTORS[unit || "px"][target]
}

/** The value of a length in the unit of another one */
export const valueLike = (from: Length, { unit }: Length): number => inUnit(from, unit || "px")

export const formatLength = ({ value, unit }: Length): string => value + unit

export const times = ({ value, unit }: Length, factor: number): Length => ({ value: value * factor, unit })

function inSameUnit(a: Length, b: Length): [Length, Length] {
	const [unitA, unitB] = [a.unit || "px", b.unit || "px"]
	if (unitA === unitB) {
		return [a, b]
	}
	return UNIT_PRIORITY.indexOf(unitA) < UNIT_PRIORITY.indexOf(unitB) ?
			[a, length(inUnit(b, unitA), unitA)]
		:	[length(inUnit(a, unitB), unitB), b]
}

export function plus(a: Length, b: Length): Length {
	const [first, second] = inSameUnit(a, b)
	return { value: first.value + second.value, unit: first.unit }
}

export function isSameLength(a: Length, b: Length): boolean {
	const [first, second] = inSameUnit(a, b)
	return first.value === second.value
}

/** A number for TikZ: at most 3 digits after the point */
export function roundTikz(n: number): string {
	return n.toLocaleString("en", {
		maximumFractionDigits: 3,
		notation: "standard",
	})
}

/** As it is saved: rounded to 3 digits */
export function roundVector({ x, y }: Vector): Vector {
	return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 }
}

/** Point of the canvas in px as a coordinate in cm, "1, -2.5" */
export const tikzCoordinate = ({ x, y }: Vector): string =>
	`${roundTikz(x * UNIT_FACTORS.px.cm)}, ${roundTikz(-y * UNIT_FACTORS.px.cm)}`

export const add = (a: Vector, b: Vector): Vector => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Vector, b: Vector): Vector => ({ x: a.x - b.x, y: a.y - b.y })
export const scaled = (a: Vector, factor: number): Vector => ({ x: a.x * factor, y: a.y * factor })
/** Each coordinate with its own factor */
export const stretched = (a: Vector, factors: Vector): Vector => ({ x: a.x * factors.x, y: a.y * factors.y })

export function isSamePoint(a: Vector, b: Vector, tolerance = 1e-7): boolean {
	return Math.abs(a.x - b.x) < tolerance && Math.abs(a.y - b.y) < tolerance
}

/** Turns a point counterclockwise (y points down) */
export function rotated(point: Vector, degrees: number, center: Vector = { x: 0, y: 0 }): Vector {
	const { x, y } = sub(point, center)
	const angle = (Math.PI / 180) * degrees
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
	return { x: cos * x + sin * y + center.x, y: -sin * x + cos * y + center.y }
}

/** An angle between -180 (included) and 180 degrees */
export const normalizedAngle = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180

/** As in SVG: x' = a x + c y + e, y' = b x + d y + f */
export interface Matrix {
	readonly a: number
	readonly b: number
	readonly c: number
	readonly d: number
	readonly e: number
	readonly f: number
}

/** First the second, then the first */
export function multiply(l: Matrix, r: Matrix): Matrix {
	return {
		a: l.a * r.a + l.c * r.b,
		b: l.b * r.a + l.d * r.b,
		c: l.a * r.c + l.c * r.d,
		d: l.b * r.c + l.d * r.d,
		e: l.e + l.a * r.e + l.c * r.f,
		f: l.f + l.b * r.e + l.d * r.f,
	}
}

/** Turns counterclockwise around (0,0), then moves */
export function turning(degrees: number, move: Vector = { x: 0, y: 0 }): Matrix {
	const angle = ((-degrees % 360) * Math.PI) / 180
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
	return { a: cos, b: sin, c: -sin, d: cos, e: move.x, f: move.y }
}

/** From the coordinates of a drawing to the canvas: `origin` goes to `position`, scaled and then turned around it */
export function placementMatrix(origin: Vector, scale: Vector, degrees: number, position: Vector): Matrix {
	const scaling: Matrix = {
		a: scale.x,
		b: 0,
		c: 0,
		d: scale.y,
		// `origin` is added and subtracted again like in svg.js, for the same rounding errors
		e: -origin.x * scale.x + origin.x - origin.x,
		f: -origin.y * scale.y + origin.y - origin.y,
	}
	return multiply(turning(degrees, position), scaling)
}

export const transformed = ({ x, y }: Vector, m: Matrix): Vector => ({
	x: m.a * x + m.c * y + m.e,
	y: m.b * x + m.d * y + m.f,
})

export function inverse(m: Matrix): Matrix {
	const determinant = m.a * m.d - m.b * m.c
	const [a, b] = [m.d / determinant, -m.b / determinant]
	const [c, d] = [-m.c / determinant, m.a / determinant]
	return { a, b, c, d, e: -(a * m.e + c * m.f), f: -(b * m.e + d * m.f) }
}

/** Without the rounding errors of moving, which would draw a symbol again */
export const rounded = (value: number): number => Math.round(value * 1e6) / 1e6
