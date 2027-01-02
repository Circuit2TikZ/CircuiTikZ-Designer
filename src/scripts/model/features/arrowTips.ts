import { type Feature, readChoice } from "../feature.ts"
import { type ChoiceEntry, header, type Row } from "../rows.ts"
import { add, scaled, sub, type Vector } from "../values.ts"

export interface ArrowTip extends ChoiceEntry {
	tikz: string
	/** How far the line ends before the point of the tip, relative to the size of the tip */
	setBack: number
	/** The width of its outline, relative to the one of the line. 0 if it is missing. */
	strokeFactor?: number
	/** Where its drawing in index.html starts, relative to its point */
	origin?: Vector
}

export const arrowTipChoices: ArrowTip[] = [
	{ key: "none", name: "none", tikz: "", setBack: 0 },
	{ key: "stealth", name: "stealth", tikz: "stealth", setBack: 0.5 },
	{ key: "stealthR", name: "stealth reversed", tikz: "stealth reversed", setBack: 0.5 },
	{ key: "latex", name: "latex", tikz: "latex", setBack: 0.5 },
	{ key: "latexR", name: "latex reversed", tikz: "latex reversed", setBack: 0.5 },
	{ key: "to", name: "to", tikz: "to", setBack: 0.1, strokeFactor: 0.7, origin: { x: -1, y: -0.6 } },
	{
		key: "toR",
		name: "to reversed",
		tikz: "to reversed",
		setBack: 0.4,
		strokeFactor: 0.7,
		origin: { x: -1, y: -0.6 },
	},
	{ key: "line", name: "line", tikz: "|", setBack: 0, strokeFactor: 1, origin: { x: -0.5, y: -0.5 } },
]

/** The tips at the ends of a line, by their keys, or "none" */
export interface WithArrowTips {
	readonly startArrow: string
	readonly endArrow: string
}

const NONE = "none"

export const arrowTips: Feature<WithArrowTips> = {
	fields: ["startArrow", "endArrow"],
	read: ({ startArrow, endArrow }) => ({
		startArrow: readChoice(startArrow || NONE, arrowTipChoices, "startArrow"),
		endArrow: readChoice(endArrow || NONE, arrowTipChoices, "endArrow"),
	}),
	write: ({ startArrow, endArrow }) => ({
		...(startArrow !== NONE && { startArrow }),
		...(endArrow !== NONE && { endArrow }),
	}),
}

/** Undefined for "none" */
const tipOf = (key: string) => (key === NONE ? undefined : arrowTipChoices.find((tip) => tip.key === key))

/** The size of the tips in px, in which TikZ has magic numbers. @param lineWidth in pt */
const sizeOfTips = (lineWidth: number) => lineWidth * 4.5 + 2.8

/** A tip on the canvas. Its drawing has the size 1. */
export interface PlacedTip {
	key: string
	/** The point of the tip */
	at: Vector
	/** In degrees, clockwise */
	rotation: number
	scale: number
	origin: Vector
	/** In the coordinates of its drawing */
	strokeWidth: number
}

/**
 * @param at the end of the line
 * @param from where the line comes from
 * @param lineWidth in pt
 * @param lineWidthPx the same in px
 */
export function placeTip(
	key: string,
	at: Vector,
	from: Vector,
	lineWidth: number,
	lineWidthPx: number
): PlacedTip | null {
	const tip = tipOf(key)
	if (!tip) {
		return null
	}
	const direction = sub(at, from)
	const scale = sizeOfTips(lineWidth)
	return {
		key,
		at,
		rotation: (Math.atan2(direction.y, direction.x) * 180) / Math.PI,
		scale,
		origin: tip.origin ?? { x: -1, y: -0.5 },
		strokeWidth: (lineWidthPx / scale) * (tip.strokeFactor ?? 0),
	}
}

/** Where the line ends to make room for the tip, see `placeTip` */
export function lineEnd(key: string, at: Vector, from: Vector, lineWidth: number): Vector {
	const direction = sub(from, at)
	const length = Math.sqrt(direction.x ** 2 + direction.y ** 2)
	const setBack = sizeOfTips(lineWidth) * (tipOf(key)?.setBack ?? 0)
	return length > 0 && setBack > 0 ?
			add(at, scaled({ x: direction.x / length, y: direction.y / length }, setBack))
		:	at
}

export function arrowTipsTikz({ startArrow, endArrow }: WithArrowTips): string[] {
	const [start, end] = [tipOf(startArrow)?.tikz ?? "", tipOf(endArrow)?.tikz ?? ""]
	return start || end ? [`${start}-${end}`] : []
}

export const arrowTipsRows = ({ startArrow, endArrow }: WithArrowTips): Row<WithArrowTips>[] => [
	header("options", "Arrows", "arrows:header"),
	{
		type: "choice",
		id: "arrows:start",
		category: "options",
		label: "Start",
		value: startArrow,
		standard: NONE,
		entries: arrowTipChoices,
		set: (startArrow) => ({ startArrow }),
	},
	{
		type: "choice",
		id: "arrows:end",
		category: "options",
		label: "End",
		value: endArrow,
		standard: NONE,
		entries: arrowTipChoices,
		set: (endArrow) => ({ endArrow }),
	},
]
