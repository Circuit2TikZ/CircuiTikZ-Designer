import type { Feature } from "../feature.ts"
import { add, roundVector, type Vector } from "../values.ts"
import { mirrorAround, readPoints, turnAround } from "./points.ts"

/** The geometry of a polygon: a closed path with straight lines */
export interface Corners {
	readonly points: readonly Vector[]
}

export const corners: Feature<Corners> = {
	fields: ["points"],
	read: ({ points }) => ({ points: readPoints(points, 1) }),
	write: ({ points }) => ({ points: points.map(roundVector) }),
}

export const moveBy = ({ points }: Corners, delta: Vector): Corners => ({
	points: points.map((point) => add(point, delta)),
})

/** Turns it counterclockwise around its middle */
export const rotateBy = ({ points }: Corners, degrees: number): Corners => ({
	points: points.map(turnAround(points, degrees)),
})

export const flip = ({ points }: Corners, horizontal: boolean): Corners => ({
	points: points.map(mirrorAround(points, horizontal)),
})

export const movePoint = ({ points }: Corners, index: number, to: Vector): Corners => ({
	points: points.map((point, i) => (i === index ? to : point)),
})
