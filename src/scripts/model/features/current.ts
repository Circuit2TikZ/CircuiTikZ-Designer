import { type Annotation, currentDefaults, drawCurrent, type PlacedPath } from "../../ctikz/annotations.ts"
import { compact, type Feature, readNumber, readObject, readOptional, readText, type SavedFields } from "../feature.ts"
import { header, type Row } from "../rows.ts"
import type { Surroundings } from "../surroundings.ts"
import { tikzValue } from "../tikz.ts"

/** The current of a path component */
export interface Current {
	/** LaTeX code, with formulas in $ signs. The component has no current if it is empty. */
	readonly label: string
	/** How far along the line its arrow is, from 0 to 1. null: it follows the global default */
	readonly dist: number | null
	/** null is CircuiTikZ's default. Only files have it, the panel always sets one of the two. */
	readonly backwards: boolean | null
	/** Before the symbol instead of behind it, null as for `backwards` */
	readonly start: boolean | null
	/** Whether the label is below the line */
	readonly below: boolean
}

export interface WithCurrent {
	readonly current: Current
}

const flag = (value: unknown) => (value === undefined || value === null ? null : Boolean(value))

export const current: Feature<WithCurrent> = {
	fields: ["current"],
	read(saved) {
		const read: SavedFields = readObject(saved.current, "current") ?? { label: "", backwards: false, start: false }
		return {
			current: {
				label: readText(read.label, "current.label"),
				dist: readOptional(read.dist, "current.dist", readNumber),
				backwards: flag(read.backwards),
				start: flag(read.start),
				below: Boolean(read.below),
			},
		}
	},
	write({ current: { label, dist, backwards, start, below } }) {
		return label === "" ?
				{}
			:	{
					current: compact({
						label,
						dist: dist ?? undefined,
						backwards: backwards ?? undefined,
						start: start ?? undefined,
						below: below || undefined,
					}),
				}
	},
}

/**
 * Null if there is none. The positions are relative to the start of the path.
 *
 * @param voltageIsBackward changes the default direction
 */
export function drawPathCurrent(
	{ current }: WithCurrent,
	path: PlacedPath,
	voltageIsBackward: boolean,
	{ measure, font }: Surroundings
): Annotation | null {
	return current.label === "" ?
			null
		:	drawCurrent(
				path,
				{
					backward: current.backwards ?? undefined,
					before: current.start ?? undefined,
					below: current.below,
					distance: current.dist ?? undefined,
				},
				voltageIsBackward,
				measure.label(current.label),
				font
			)
}

/** @param path null if CircuiTikZ doesn't know the component */
export function currentTikz({ current }: WithCurrent, path: PlacedPath | null, voltageIsBackward: boolean): string[] {
	if (current.label === "") {
		return []
	}
	const defaults = path ? currentDefaults(path, voltageIsBackward) : { backward: false, before: false, below: false }
	const backward = current.backwards ?? defaults.backward
	const before = current.start ?? defaults.before

	// the default direction and position of the arrow, and the default side of the label, are left out
	const side = current.below ? "_" : "^"
	const direction = backward ? "<" : ">"
	const placement =
		before !== defaults.before || backward !== defaults.backward ?
			before ? direction + side
			:	side + direction
		: current.below !== defaults.below ? side
		: ""
	return [
		`i${placement}=${tikzValue(current.label)}`,
		// written even if it is CircuiTikZ's: the global default may differ
		...(current.dist === null ? [] : [`current/distance=${current.dist}`]),
	]
}

/** @param path for what the global default is, null if CircuiTikZ doesn't know the component */
export function currentRows({ current }: WithCurrent, path: PlacedPath | null): Row<WithCurrent>[] {
	const change = (values: Partial<Current>) => ({ current: { ...current, ...values } })
	return [
		header("current", "Current label", "current:header"),
		{
			type: "labelText",
			id: "current:label",
			category: "current",
			label: "Current",
			value: current.label,
			set: (label) => change({ label }),
		},
		{
			type: "switch",
			id: "current:backwards",
			category: "current",
			label: "Backwards",
			value: current.backwards,
			standard: null,
			set: (backwards) => change({ backwards }),
		},
		{
			type: "switch",
			id: "current:below",
			category: "current",
			label: "Label below",
			value: current.below,
			standard: false,
			set: (on) => change({ below: on === true }),
		},
		{
			type: "switch",
			id: "current:start",
			category: "current",
			label: "At start",
			value: current.start,
			standard: null,
			set: (start) => change({ start }),
		},
		{
			type: "defaultNumber",
			id: "current:distance",
			category: "current",
			label: "Distance",
			tooltip: "How far along the line the current arrow is.",
			value: current.dist,
			inherited: path?.setting("current/distance") ?? 0.5,
			slider: { min: 0, max: 1, step: 0.1 },
			typed: { min: 0, max: 1 },
			set: (dist) => change({ dist }),
		},
	]
}
