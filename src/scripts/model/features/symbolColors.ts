import { type Color, readColor, rgbColor, tikzColor } from "../color.ts"
import type { Feature } from "../feature.ts"
import { header, type Row } from "../rows.ts"

/**
 * The colors of a symbol: of its lines, and a fill color if its shape can be filled. They are kept as they were saved.
 * Unlike the stroke and the fill of a rectangle, the drawing has parts with other colors. So the canvas sets them as CSS
 * variables (root defaults in styles.scss): `--stroke-color` for the drawing and `--fill-color` for the fillable parts.
 */
export interface WithSymbolColors {
	readonly drawColor: Color
	readonly fillColor: Color
}

/** @param fillable whether the shape can be filled. A fill color isn't saved otherwise. */
export const symbolColors = (fillable: boolean): Feature<WithSymbolColors> => ({
	fields: ["drawColor", "fillColor"],
	read: ({ drawColor, fillColor }) => ({
		drawColor: readColor(drawColor),
		fillColor: fillable ? readColor(fillColor) : null,
	}),
	write: ({ drawColor, fillColor }) => ({ ...(drawColor && { drawColor }), ...(fillColor && { fillColor }) }),
})

/**
 * They belong to the options of the symbol (`to[…]`) and not to the ones of `\draw`, which would color the leads, too.
 *
 * @param strokeKey the key that colors the lines: "draw" for a node. In `to[…]`, CircuiTikZ uses `draw` for itself, there
 *   it is "color".
 */
export const symbolColorsTikz = ({ drawColor, fillColor }: WithSymbolColors, strokeKey: "draw" | "color"): string[] => [
	...(drawColor ? [`${strokeKey}=${tikzColor(drawColor)}`] : []),
	...(fillColor ? [`fill=${tikzColor(fillColor)}`] : []),
]

export function symbolColorsRows(
	{ drawColor, fillColor }: WithSymbolColors,
	fillable: boolean
): Row<WithSymbolColors>[] {
	return [
		header("stroke", "Stroke", "symbolcolor:stroke_header"),
		{
			type: "color",
			id: "symbolcolor:draw",
			category: "stroke",
			label: "Color",
			value: drawColor,
			set: (color) => ({ drawColor: color && rgbColor(color) }),
		},
		...(fillable ?
			([
				header("fill", "Fill", "symbolcolor:fill_header"),
				{
					type: "color",
					id: "symbolcolor:fill",
					category: "fill",
					label: "Color",
					value: fillColor,
					set: (color) => ({ fillColor: color && rgbColor(color) }),
				},
			] satisfies Row<WithSymbolColors>[])
		:	[]),
	]
}
