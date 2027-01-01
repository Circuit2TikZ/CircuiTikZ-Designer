import { type Feature, readNumber, readObject } from "../feature.ts"
import { type Matrix, normalizedAngle, placementMatrix, roundVector, type Vector } from "../values.ts"

/** The geometry of everything that is a TikZ node */
export interface NodePlace {
	/** Of its anchor on the canvas */
	readonly position: Vector
	/** In degrees, counterclockwise */
	readonly rotation: number
	/** A negative factor mirrors it */
	readonly scale: Vector
}

function readVector(value: unknown, name: string): Vector {
	const point = readObject(value, name)
	return { x: readNumber(point?.x, `${name}.x`), y: readNumber(point?.y, `${name}.y`) }
}

export const nodePlace: Feature<NodePlace> = {
	fields: ["position", "rotation", "scale"],
	read: ({ position, rotation, scale }) => ({
		position: readVector(position, "position"),
		rotation: rotation ? readNumber(rotation, "rotation") : 0,
		scale: scale ? readVector(scale, "scale") : { x: 1, y: 1 },
	}),
	write: ({ position, rotation, scale }) => ({
		position: roundVector(position),
		...(rotation !== 0 && { rotation }),
		...((scale.x !== 1 || scale.y !== 1) && { scale: { ...scale } }),
	}),
}

/** @param origin the anchor in the coordinates of its drawing */
export const matrixOf = ({ position, rotation, scale }: NodePlace, origin: Vector): Matrix =>
	placementMatrix(origin, scale, rotation, position)

/** Without a turn by 180° if mirroring can do the same */
function simplified({ rotation: saved, scale: { x, y } }: NodePlace): { rotation: number; scale: Vector } {
	const rotation = saved === -180 ? 180 : saved
	if (rotation === 180) {
		return { rotation: 0, scale: { x: -x, y: -y } }
	}
	return x < 0 && y < 0 ? { rotation: rotation + 180, scale: { x: -x, y: -y } } : { rotation, scale: { x, y } }
}

export function nodePlaceTikz(place: NodePlace): string[] {
	const { rotation, scale } = simplified(place)
	return [
		...(rotation !== 0 ? [`rotate=${rotation}`] : []),
		...(scale.x !== 1 ? [`xscale=${scale.x}`] : []),
		...(scale.y !== 1 ? [`yscale=${scale.y}`] : []),
	]
}

export const rotateBy = ({ rotation }: NodePlace, degrees: number) => ({
	rotation: normalizedAngle(rotation + degrees),
})

/** @param horizontal whether it is mirrored at a horizontal line, otherwise at a vertical one */
export const flip = ({ rotation, scale }: NodePlace, horizontal: boolean) => ({
	rotation: normalizedAngle(horizontal ? -rotation : 180 - rotation),
	scale: { x: scale.x, y: -scale.y },
})

/** For shapes that look the same when they are mirrored: it only turns them */
export const flipSymmetric = ({ rotation }: NodePlace, horizontal: boolean) => ({
	rotation: normalizedAngle((horizontal ? 0 : 180) - rotation),
})
