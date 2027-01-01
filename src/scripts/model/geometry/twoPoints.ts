import type { Feature } from "../feature.ts"
import { add, roundVector, rotated, scaled, type Vector } from "../values.ts"

/** The geometry of everything that CircuiTikZ places between two points with `to[…]`. All changes are made to the points. */
export interface TwoPoints {
	readonly points: readonly [start: Vector, end: Vector]
}

function readPoint(value: unknown): Vector {
	const { x, y } = (value ?? {}) as Record<string, unknown>
	if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
		throw new Error("It has a point without coordinates")
	}
	return { x, y }
}

export const twoPoints: Feature<TwoPoints> = {
	fields: ["points"],
	read({ points }) {
		if (!Array.isArray(points) || points.length !== 2) {
			throw new Error("It doesn't have two points")
		}
		return { points: [readPoint(points[0]), readPoint(points[1])] }
	},
	write: ({ points }) => ({ points: points.map(roundVector) }),
}

export const middleOf = ({ points: [start, end] }: TwoPoints): Vector => scaled(add(start, end), 0.5)

/** The direction of the path in degrees, counterclockwise */
export const directionOf = ({ points: [start, end] }: TwoPoints): number =>
	(Math.atan2(start.y - end.y, end.x - start.x) * 180) / Math.PI

export const moveBy = ({ points: [start, end] }: TwoPoints, delta: Vector): TwoPoints => ({
	points: [add(start, delta), add(end, delta)],
})

export const movePoint = ({ points: [start, end] }: TwoPoints, index: number, to: Vector): TwoPoints => ({
	points: index === 0 ? [to, end] : [start, to],
})

/** Turns it counterclockwise around its middle */
export function rotateBy(data: TwoPoints, degrees: number): TwoPoints {
	const [start, end] = data.points
	const middle = middleOf(data)
	return { points: [rotated(start, degrees, middle), rotated(end, degrees, middle)] }
}

/** @param horizontal whether it is mirrored at a horizontal line through its middle, otherwise at a vertical one */
export function flip({ points: [start, end] }: TwoPoints, horizontal: boolean): TwoPoints {
	return {
		points:
			horizontal ?
				[
					{ x: start.x, y: end.y },
					{ x: end.x, y: start.y },
				]
			:	[
					{ x: end.x, y: start.y },
					{ x: start.x, y: end.y },
				],
	}
}
