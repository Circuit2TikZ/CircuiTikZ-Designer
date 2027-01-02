import { type Feature, readNumber, readObject } from "../feature.ts"
import { inUnit, length, roundTikz, roundVector, type Vector } from "../values.ts"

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

/** The size of the shape inside of the outline: TikZ and SVG draw half of the outline outside of it. In px. */
export const innerSize = ({ size }: WithSize, outline: number): Vector => ({
	x: Math.max(0, size.x - outline),
	y: Math.max(0, size.y - outline),
})

/** @param outline the width of the outline in px */
export function sizeTikz({ size }: WithSize, outline: number): { width: string; height: string } {
	const inCm = (value: number) => `${roundTikz(inUnit(length(value - outline, "px"), "cm"))}cm`
	return { width: `minimum width=${inCm(size.x)}`, height: `minimum height=${inCm(size.y)}` }
}
