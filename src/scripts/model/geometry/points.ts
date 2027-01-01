import type { Box } from "../measure.ts"
import { rotated, type Vector } from "../values.ts"

// What the geometries have in common that consist of points on the canvas

export function readPoint(value: unknown): Vector {
	const { x, y } = (value ?? {}) as Record<string, unknown>
	if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
		throw new Error("It has a point without coordinates")
	}
	return { x, y }
}

/** @param least how many points it has to have */
export function readPoints(value: unknown, least: number): Vector[] {
	if (!Array.isArray(value) || value.length < least) {
		throw new Error(`It has fewer than ${least} points`)
	}
	return value.map(readPoint)
}

export function boxOf(points: readonly Vector[]): Box {
	const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)]
	return { min: { x: Math.min(...xs), y: Math.min(...ys) }, max: { x: Math.max(...xs), y: Math.max(...ys) } }
}

export const sizeOfBox = ({ min, max }: Box): Vector => ({ x: max.x - min.x, y: max.y - min.y })

/** The middle of the box around the points. They are turned and mirrored around it. */
export function middleOfBox(box: Box): Vector {
	const { x, y } = sizeOfBox(box)
	return { x: box.min.x + x / 2, y: box.min.y + y / 2 }
}

/** What a turn counterclockwise does with each of the points */
export function turnAround(points: readonly Vector[], degrees: number): (point: Vector) => Vector {
	const middle = middleOfBox(boxOf(points))
	return (point) => rotated(point, degrees, middle)
}

/**
 * What mirroring does with each of the points
 *
 * @param horizontal whether it is at a horizontal line, otherwise at a vertical one
 */
export function mirrorAround(points: readonly Vector[], horizontal: boolean): (point: Vector) => Vector {
	const middle = middleOfBox(boxOf(points))
	return ({ x, y }) => (horizontal ? { x, y: 2 * middle.y - y } : { x: 2 * middle.x - x, y })
}
