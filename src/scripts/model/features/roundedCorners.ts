import { type Feature, readLength } from "../feature.ts"
import { MAX_LENGTH, type Row } from "../rows.ts"
import { formatLength, inUnit, type Length, length, roundTikz } from "../values.ts"

/** TikZ's `rounded corners`, one value for all corners. They also round the fill, without an outline, too. */
export interface WithRoundedCorners {
	readonly roundedCorners: Length
}

export const roundedCorners: Feature<WithRoundedCorners> = {
	fields: ["roundedCorners"],
	read: (saved) => ({
		roundedCorners: saved.roundedCorners ? readLength(saved.roundedCorners, "roundedCorners") : length(0, "pt"),
	}),
	write: ({ roundedCorners }) => (roundedCorners.value > 0 ? { roundedCorners: formatLength(roundedCorners) } : {}),
}

/** @param inset the radius that is drawn in px: the shape can be too small for the one that is set */
export const roundedCornersTikz = (inset: number): string[] =>
	inset > 0 ? [`rounded corners=${roundTikz(inUnit(length(inset, "px"), "pt"))}pt`] : []

export const roundedCornersRow = ({ roundedCorners }: WithRoundedCorners): Row<WithRoundedCorners> => ({
	type: "number",
	id: "corners:rounded",
	category: "stroke",
	label: "Rounded corners",
	value: roundedCorners.value,
	standard: 0,
	unit: roundedCorners.unit,
	slider: { min: 0, max: 50, step: 0.5 },
	typed: { min: 0, max: MAX_LENGTH },
	set: (value) => ({ roundedCorners: { ...roundedCorners, value } }),
})
