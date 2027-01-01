import { type Feature, readNumber } from "../feature.ts"
import type { NodePlace } from "../geometry/nodePlace.ts"
import { MAX_FACTOR, type Row } from "../rows.ts"

/** The size of a path component, as the key `bipoles/length`: its lines keep their width */
export interface WithScale {
	readonly scale: number
}

export const pathScale: Feature<WithScale> = {
	fields: ["scale"],
	read: ({ scale }) => ({ scale: scale ? readNumber(scale, "scale") : 1 }),
	write: ({ scale }) => (scale === 1 ? {} : { scale }),
}

export const pathScaleTikz = ({ scale }: WithScale): string[] =>
	scale === 1 ? [] : [`/tikz/circuitikz/bipoles/length=${(scale * 1.4).toPrecision(3)}cm`]

/** What the rows of both scales have in common */
const scaleRow = <Data>(value: number, set: (value: number) => Partial<Data>): Row<Data> => ({
	type: "number",
	id: "manipulation:scale",
	category: "manipulation",
	label: "Scale",
	value,
	unit: "",
	slider: { min: 0.1, max: 10, step: 0.01 },
	typed: { min: 0.1, max: MAX_FACTOR },
	set,
})

export const pathScaleRow = ({ scale }: WithScale): Row<WithScale> => scaleRow(scale, (value) => ({ scale: value }))

/** The one of a node is a part of its geometry. It has the same size in both directions, the signs mirror it. */
export const nodeScaleRow = ({ scale }: NodePlace): Row<NodePlace> =>
	scaleRow(Math.abs(scale.x), (value) => ({
		scale: { x: Math.sign(scale.x) * value, y: Math.sign(scale.y) * value },
	}))
