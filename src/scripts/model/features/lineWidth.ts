import { DEFAULT_LINE_WIDTH } from "../../ctikz/nodeDrawing.ts"
import { type Feature, readLength } from "../feature.ts"
import type { Row } from "../rows.ts"
import { formatLength, inUnit, type Length, length, valueLike } from "../values.ts"

/**
 * TikZ's `line width` of the whole component: of the node, or of the `\draw` of a path component, so its leads, poles and
 * arrows have it, too. CircuiTikZ's thicknesses are relative to it. How thick only the symbol is, is
 * `<class>/thickness`, see symbolOptions.ts.
 */
export interface WithLineWidth {
	readonly lineWidth: Length
}

/** In pt */
export const lineWidthOf = ({ lineWidth }: WithLineWidth): number => inUnit(lineWidth, "pt")

export const lineWidth: Feature<WithLineWidth> = {
	fields: ["lineWidth"],
	read: (saved) => ({
		lineWidth: saved.lineWidth ? readLength(saved.lineWidth, "lineWidth") : length(DEFAULT_LINE_WIDTH, "pt"),
	}),
	write: (data) => (lineWidthOf(data) === DEFAULT_LINE_WIDTH ? {} : { lineWidth: formatLength(data.lineWidth) }),
}

export const lineWidthTikz = (data: WithLineWidth): string[] =>
	lineWidthOf(data) === DEFAULT_LINE_WIDTH ? [] : [`line width=${lineWidthOf(data)}pt`]

export const lineWidthRow = ({ lineWidth }: WithLineWidth): Row<WithLineWidth> => ({
	type: "number",
	id: "symbolcolor:width",
	category: "stroke",
	label: "Line width",
	tooltip: "The width of all lines of the component",
	value: lineWidth.value,
	standard: valueLike(length(DEFAULT_LINE_WIDTH, "pt"), lineWidth),
	unit: lineWidth.unit,
	slider: { min: 0.1, max: 5, step: 0.1 },
	// from about 22 pt, LaTeX can't draw some switches
	typed: { min: 0.1, max: 20 },
	set: (value) => ({ lineWidth: { ...lineWidth, value } }),
})
