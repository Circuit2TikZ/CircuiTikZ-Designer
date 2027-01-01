import { type Feature, readNumber } from "../feature.ts"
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

export const pathScaleRow = ({ scale }: WithScale): Row<WithScale> => ({
	type: "number",
	id: "manipulation:scale",
	category: "manipulation",
	label: "Scale",
	value: scale,
	unit: "",
	slider: { min: 0.1, max: 10, step: 0.01 },
	typed: { min: 0.1, max: MAX_FACTOR },
	set: (value) => ({ scale: value }),
})
