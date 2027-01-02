import { type LabelOptions, type PlacedPath, placeLabel } from "../../ctikz/annotations.ts"
import { UNIT_PT } from "../../ctikz/optstore.ts"
import type { TextPlacement } from "../../ctikz/annotations.ts"
import { type Color, hexColor } from "../color.ts"
import { compact, type Feature, readLength, readObject, readText } from "../feature.ts"
import type { Surroundings } from "../surroundings.ts"
import { header, MAX_FACTOR, type Row } from "../rows.ts"
import { coloredTikz } from "../tikz.ts"
import { formatLength, inUnit, isSameLength, type Length, length, roundTikz, valueLike } from "../values.ts"

/** The label of a component between two points, beside its symbol */
export interface PathLabel {
	/** LaTeX code, with formulas in $ signs. The component has no label if it is empty. */
	readonly value: string
	readonly otherSide: boolean
	/** From the symbol, with the default distance of CircuiTikZ */
	readonly distance: Length
	readonly color: Color
}

export interface WithPathLabel {
	readonly label: PathLabel
}

export const DEFAULT_DISTANCE = length(0.12, "cm")

export const pathLabel: Feature<WithPathLabel> = {
	fields: ["label"],
	read(saved) {
		const label = readObject(saved.label, "label")
		return {
			label: {
				value: label ? readText(label.value, "label.value") : "",
				otherSide: Boolean(label?.otherSide),
				distance: label?.distance ? readLength(label.distance, "label.distance") : DEFAULT_DISTANCE,
				color: label?.color ? hexColor(String(label.color)) : null,
			},
		}
	},
	write({ label: { value, otherSide, distance, color } }) {
		return value === "" ?
				{}
			:	{
					label: compact({
						value,
						otherSide: otherSide || undefined,
						distance: isSameLength(distance, DEFAULT_DISTANCE) ? undefined : formatLength(distance),
						color: color ?? undefined,
					}),
				}
	},
}

/** `label distance`: what is added to the default distance, in cm */
const extraDistance = ({ distance }: PathLabel) => inUnit(distance, "cm") - inUnit(DEFAULT_DISTANCE, "cm")

/** Where the label goes, relative to the start of the path. Null if there is none. */
export function placePathLabel(
	{ label }: WithPathLabel,
	path: PlacedPath,
	{ settings, measure, font }: Surroundings
): TextPlacement | null {
	return label.value === "" ?
			null
		:	placeLabel(
				path,
				{
					align: settings.labelOrientation as LabelOptions["align"],
					below: label.otherSide,
					distance: extraDistance(label) * UNIT_PT.cm,
				},
				measure.label(label.value),
				font
			)
}

export function pathLabelTikz({ label }: WithPathLabel): string[] {
	if (label.value === "") {
		return []
	}
	const distance = extraDistance(label)
	const text = coloredTikz(label.value, label.color)
	return [
		`l${label.otherSide ? "_" : ""}={${text}}`,
		...(Math.abs(distance) > 0.0001 ? [`label distance=${roundTikz(distance)}cm`] : []),
	]
}

export function pathLabelRows({ label }: WithPathLabel): Row<WithPathLabel>[] {
	const change = (values: Partial<PathLabel>) => ({ label: { ...label, ...values } })
	return [
		header("label", "Label", "label:header"),
		{
			type: "labelText",
			id: "label:label",
			category: "label",
			label: "Label",
			value: label.value,
			set: (value) => change({ value }),
		},
		{
			type: "number",
			id: "label:gap",
			category: "label",
			label: "Gap",
			value: label.distance.value,
			standard: valueLike(DEFAULT_DISTANCE, label.distance),
			unit: label.distance.unit,
			slider: { min: -0.5, max: 1, step: 0.01 },
			typed: { min: -MAX_FACTOR, max: MAX_FACTOR },
			set: (value) => change({ distance: { ...label.distance, value } }),
		},
		{
			type: "color",
			id: "label:color",
			category: "label",
			label: "Color",
			value: label.color,
			set: (color) => change({ color: color && hexColor(color) }),
		},
		{
			type: "switch",
			id: "label:side",
			category: "label",
			label: "Switch side",
			value: label.otherSide,
			standard: false,
			set: (on) => change({ otherSide: on === true }),
		},
	]
}
