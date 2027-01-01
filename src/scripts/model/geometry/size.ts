import { type Feature, readNumber, readObject } from "../feature.ts"
import { roundVector, type Vector } from "../values.ts"

/** The size of a shape in px, with its outline */
export interface WithSize {
	readonly size: Vector
}

export const shapeSize: Feature<WithSize> = {
	fields: ["size"],
	read(saved) {
		const size = readObject(saved.size, "size")
		return { size: { x: readNumber(size?.x, "size.x"), y: readNumber(size?.y, "size.y") } }
	},
	write: ({ size }) => ({ size: roundVector(size) }),
}
