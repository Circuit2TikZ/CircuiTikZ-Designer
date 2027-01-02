import { type Color, percentOf, readColor, readOpacity, rgbColor, tikzColor } from "../color.ts"
import { type Feature, readChoice, readLength, readObject } from "../feature.ts"
import { type ChoiceEntry, header, MAX_LENGTH, type Row } from "../rows.ts"
import { formatLength, inUnit, isSameLength, type Length, length, valueLike, times } from "../values.ts"

export interface StrokeStyle extends ChoiceEntry {
	/** The lengths of the lines and the gaps, relative to the line width */
	dasharray: number[]
}

export const strokeStyles: StrokeStyle[] = [
	{ key: "solid", name: "solid", dasharray: [1, 0] },
	{ key: "dotted", name: "dotted", dasharray: [1, 4] },
	{ key: "denselydotted", name: "densely dotted", dasharray: [1, 2] },
	{ key: "looselydotted", name: "loosely dotted", dasharray: [1, 8] },
	{ key: "dashed", name: "dashed", dasharray: [4, 4] },
	{ key: "denselydashed", name: "densely dashed", dasharray: [4, 2] },
	{ key: "looselydashed", name: "loosely dashed", dasharray: [4, 8] },
	{ key: "dashdot", name: "dash dot", dasharray: [4, 2, 1, 2] },
	{ key: "denselydashdot", name: "densely dash dot", dasharray: [4, 1, 1, 1] },
	{ key: "looselydashdot", name: "loosely dash dot", dasharray: [4, 4, 1, 4] },
	{ key: "dashdotdot", name: "dash dot dot", dasharray: [4, 2, 1, 2, 1, 2] },
	{ key: "denselydashdotdot", name: "densely dash dot dot", dasharray: [4, 1, 1, 1, 1, 1] },
	{ key: "looselydashdotdot", name: "loosely dash dot dot", dasharray: [4, 4, 1, 4, 1, 4] },
]

/** The outline of a shape */
export interface Stroke {
	/** null is the default color, unlike for a fill it is drawn */
	readonly color: Color
	/** From 0 to 1 */
	readonly opacity: number
	readonly width: Length
	readonly style: string
}

export interface WithStroke {
	readonly stroke: Stroke
}

const DEFAULT: Stroke = { color: null, opacity: 1, width: length(1, "pt"), style: "solid" }

export const stroke: Feature<WithStroke> = {
	fields: ["stroke"],
	read(saved) {
		const read = readObject(saved.stroke, "stroke")
		return {
			stroke: {
				color: readColor(read?.color),
				opacity: readOpacity(read?.opacity, "stroke.opacity"),
				width: read?.width ? readLength(read.width, "stroke.width") : DEFAULT.width,
				style: read?.style ? readChoice(read.style, strokeStyles, "stroke.style") : DEFAULT.style,
			},
		}
	},
	write({ stroke: { color, opacity, width, style } }) {
		const saved = {
			...(color !== null && { color }),
			...(opacity !== DEFAULT.opacity && { opacity }),
			...(!isSameLength(width, DEFAULT.width) && { width: formatLength(width) }),
			...(style !== DEFAULT.style && { style }),
		}
		return Object.keys(saved).length > 0 ? { stroke: saved } : {}
	},
}

const dashesOf = ({ stroke: { style, width } }: WithStroke): string[] =>
	strokeStyles.find(({ key }) => key === style)!.dasharray.map((factor) => formatLength(times(width, factor)))

/** In px, also if it isn't visible */
export const strokeWidthOf = ({ stroke: { width } }: WithStroke): number => inUnit(width, "px")

/** As SVG attributes, without the color */
export const drawnStroke = (data: WithStroke) => ({
	opacity: data.stroke.opacity,
	width: data.stroke.opacity === 0 ? 0 : strokeWidthOf(data),
	dasharray: dashesOf(data).join(" "),
})

export function strokeTikz(data: WithStroke): string[] {
	const { color, opacity, width, style } = data.stroke
	const points = inUnit(width, "pt")
	if (opacity <= 0 || points <= 0) {
		return []
	}
	const pattern = dashesOf(data).map((dash, index) => (index % 2 === 0 ? "on " : "off ") + dash)
	return [
		color === null ? "draw" : `draw=${tikzColor(color)}`,
		...(opacity !== 1 ? [`draw opacity=${opacity}`] : []),
		...(points !== 0.4 ? [`line width=${points}pt`] : []),
		...(style !== DEFAULT.style ? [`dash pattern={${pattern.join(" ")}}`] : []),
	]
}

/** @param own what a new component has instead of the usual values */
export function strokeRows({ stroke }: WithStroke, own: Partial<Stroke> = {}): Row<WithStroke>[] {
	const change = (values: Partial<Stroke>) => ({ stroke: { ...stroke, ...values } })
	const standard = { ...DEFAULT, ...own }
	return [
		header("stroke", "Stroke", "stroke:header"),
		{
			type: "color",
			id: "stroke:color",
			category: "stroke",
			label: "Color",
			value: stroke.color,
			set: (color) => change(color === null ? { color, opacity: 1 } : { color: rgbColor(color) }),
		},
		{
			type: "number",
			id: "stroke:opacity",
			category: "stroke",
			label: "Opacity",
			value: percentOf(stroke.opacity),
			standard: percentOf(standard.opacity),
			unit: "%",
			slider: { min: 0, max: 100, step: 1 },
			typed: { min: 0, max: 100 },
			set: (percent) => change({ opacity: percent / 100 }),
		},
		{
			type: "number",
			id: "stroke:width",
			category: "stroke",
			label: "Width",
			value: stroke.width.value,
			standard: valueLike(standard.width, stroke.width),
			unit: stroke.width.unit,
			slider: { min: 0, max: 10, step: 0.1 },
			typed: { min: 0, max: MAX_LENGTH },
			set: (value) => change({ width: { ...stroke.width, value } }),
		},
		{
			type: "choice",
			id: "stroke:style",
			category: "stroke",
			label: "Style",
			value: stroke.style,
			standard: standard.style,
			entries: strokeStyles,
			set: (style) => change({ style }),
		},
	]
}
