import { type Feature, readChoice } from "../feature.ts"
import { add, roundVector, type Vector } from "../values.ts"
import { mirrorAround, readPoints, turnAround } from "./points.ts"

/** How a segment goes to its end, as in TikZ: straight, first horizontal or first vertical */
export type SegmentType = "--" | "-|" | "|-"

/** One part of a path. Other types, e.g. an arc, can have more fields than where they end. */
export interface Segment {
	readonly type: SegmentType
	readonly to: Vector
}

/** The geometry of an open path: it starts somewhere, and each segment starts where the one before it ends */
export interface SegmentPath {
	readonly start: Vector
	readonly segments: readonly Segment[]
}

const types: { key: SegmentType }[] = [{ key: "--" }, { key: "-|" }, { key: "|-" }]

/** The save file has a list of points and one of directions. This one reads both and writes the points. */
export const segmentPath: Feature<SegmentPath> = {
	fields: ["points", "directions"],
	read(saved) {
		const [start, ...ends] = readPoints(saved.points, 2)
		const directions = Array.isArray(saved.directions) ? saved.directions : []
		return {
			start,
			// missing ones are straight
			segments: ends.map((to, i) => ({ type: readChoice(directions[i] || "--", types, "directions"), to })),
		}
	},
	write: (path) => ({ points: pointsOf(path).map(roundVector) }),
}

/** Only writes the directions: in the save file, the stroke is between them and the points */
export const segmentDirections: Feature<SegmentPath> = {
	fields: [],
	read: () => ({}) as SegmentPath,
	write: ({ segments }) => ({ directions: segments.map(({ type }) => type) }),
}

/** The points that the user can move */
export const pointsOf = ({ start, segments }: SegmentPath): Vector[] => [start, ...segments.map(({ to }) => to)]

/** All corners of the line, also the ones inside of a segment that is horizontal and vertical */
export function cornersOf({ start, segments }: SegmentPath): Vector[] {
	const corners = [start]
	let from = start
	for (const { type, to } of segments) {
		if (type !== "--" && from.x !== to.x && from.y !== to.y) {
			corners.push(type === "-|" ? { x: to.x, y: from.y } : { x: from.x, y: to.y })
		}
		corners.push(to)
		from = to
	}
	return corners
}

const mapPoints = ({ start, segments }: SegmentPath, change: (point: Vector) => Vector): SegmentPath => ({
	start: change(start),
	segments: segments.map((segment) => ({ ...segment, to: change(segment.to) })),
})

export const moveBy = (path: SegmentPath, delta: Vector): SegmentPath => mapPoints(path, (point) => add(point, delta))

/** Horizontal parts stay horizontal, so the types don't change */
export const flip = (path: SegmentPath, horizontal: boolean): SegmentPath =>
	mapPoints(path, mirrorAround(pointsOf(path), horizontal))

const turnedType: Record<SegmentType, SegmentType> = { "--": "--", "-|": "|-", "|-": "-|" }

/** Turns it counterclockwise around its middle. By 45°, its parts wouldn't be horizontal any more: it stays as it is. */
export function rotateBy(path: SegmentPath, degrees: number): SegmentPath {
	if (Math.abs(degrees) === 45) {
		return path
	}
	const { start, segments } = mapPoints(path, turnAround(pointsOf(path), degrees))
	return Math.abs(degrees) === 90 ?
			{ start, segments: segments.map((segment) => ({ ...segment, type: turnedType[segment.type] })) }
		:	{ start, segments }
}

/** @param index of the point, 0 is the start */
export const movePoint = ({ start, segments }: SegmentPath, index: number, to: Vector): SegmentPath =>
	index === 0 ?
		{ start: to, segments }
	:	{ start, segments: segments.map((segment, i) => (i === index - 1 ? { ...segment, to } : segment)) }

/** Changes the types of some segments */
export const withTypes = (
	{ start, segments }: SegmentPath,
	types: Readonly<Record<number, SegmentType>>
): SegmentPath => ({
	start,
	segments: segments.map((segment, i) => (i in types ? { ...segment, type: types[i] } : segment)),
})

/** Between the points, as TikZ writes it. A segment along one axis is straight. */
export function connectorsTikz({ start, segments }: SegmentPath): string[] {
	let from = start
	return segments.map(({ type, to }) => {
		const isStraight = (type === "-|" && from.y === to.y) || (type === "|-" && from.x === to.x)
		from = to
		return isStraight ? "--" : type
	})
}
