import { type Color, percentOf, readColor, readOpacity, rgbColor, tikzColor } from "../color.ts"
import { type Feature, readObject } from "../feature.ts"
import { header, type Row } from "../rows.ts"

/** The fill of a shape. Without a color, it isn't filled. */
export interface Fill {
	readonly color: Color
	/** From 0 to 1 */
	readonly opacity: number
}

export interface WithFill {
	readonly fill: Fill
}

export const fill: Feature<WithFill> = {
	fields: ["fill"],
	read(saved) {
		const read = readObject(saved.fill, "fill")
		return { fill: { color: readColor(read?.color), opacity: readOpacity(read?.opacity, "fill.opacity") } }
	},
	write({ fill: { color, opacity } }) {
		const saved = { ...(color !== null && { color }), ...(opacity !== 1 && { opacity }) }
		return Object.keys(saved).length > 0 ? { fill: saved } : {}
	},
}

export function fillTikz({ fill: { color, opacity } }: WithFill): string[] {
	if (opacity <= 0) {
		return []
	}
	return [
		...(color !== null ? [`fill=${tikzColor(color)}`] : []),
		...(opacity !== 1 ? [`fill opacity=${opacity}`] : []),
	]
}

export function fillRows({ fill }: WithFill): Row<WithFill>[] {
	return [
		header("fill", "Fill", "fill:header"),
		{
			type: "color",
			id: "fill:color",
			category: "fill",
			label: "Color",
			value: fill.color,
			set: (color) => ({ fill: color === null ? { color, opacity: 1 } : { ...fill, color: rgbColor(color) } }),
		},
		{
			type: "number",
			id: "fill:opacity",
			category: "fill",
			label: "Opacity",
			value: percentOf(fill.opacity),
			standard: 100,
			unit: "%",
			slider: { min: 0, max: 100, step: 1 },
			typed: { min: 0, max: 100 },
			set: (percent) => ({ fill: { ...fill, opacity: percent / 100 } }),
		},
	]
}
