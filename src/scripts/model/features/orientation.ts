import type { Feature } from "../feature.ts"
import { header, type Row } from "../rows.ts"

/** How the symbol of a path component is drawn on its path */
export interface WithOrientation {
	/** At the path: what was left of it is right */
	readonly mirror: boolean
	/** Across the path: what was at the start is at the end */
	readonly invert: boolean
}

export const orientation: Feature<WithOrientation> = {
	fields: ["mirror", "invert"],
	read: ({ mirror, invert }) => ({ mirror: Boolean(mirror), invert: Boolean(invert) }),
	write: ({ mirror, invert }) => ({ ...(mirror && { mirror }), ...(invert && { invert }) }),
}

export const orientationTikz = ({ mirror, invert }: WithOrientation): string[] => [
	...(mirror ? ["mirror"] : []),
	...(invert ? ["invert"] : []),
]

export const orientationRows = ({ mirror, invert }: WithOrientation): Row<WithOrientation>[] => [
	header("manipulation", "Symbol Orientation", "manipulation:header"),
	{
		type: "switch",
		id: "manipulation:mirror",
		category: "manipulation",
		label: "Mirror",
		value: mirror,
		set: (on) => ({ mirror: on === true }),
	},
	{
		type: "switch",
		id: "manipulation:invert",
		category: "manipulation",
		label: "Invert",
		value: invert,
		set: (on) => ({ invert: on === true }),
	},
]
