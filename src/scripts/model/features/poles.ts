import { documentOptions, drawPole, keysRead, type NodeDrawing } from "../../ctikz/nodeDrawing.ts"
import { isKnownDefault, tikzOption } from "../../ctikz/optionSwitches.ts"
import type { SavedOptions } from "../../save/legacyOptions.ts"
import { compact, type Feature, readChoice, readObject } from "../feature.ts"
import { header, type Row } from "../rows.ts"
import type { Vector } from "../values.ts"

//TODO: add "line join" to poles, i.e. dot (.): this is essentially just a square with side length = line width (chapter 6.4 in documentation)
export type PoleEntry = {
	key: string
	name: string
	/** for `*-o`, null if CircuiTikZ has none */
	shortcut: string | null
}
export const poleChoices: PoleEntry[] = [
	{ key: "none", name: "none", shortcut: "" },
	{ key: "circ", name: "circ", shortcut: "*" },
	{ key: "ocirc", name: "ocirc", shortcut: "o" },
	{ key: "diamondpole", name: "diamond", shortcut: "d" },
	{ key: "odiamondpole", name: "odiamond", shortcut: null },
	{ key: "squarepole", name: "square", shortcut: null },
	{ key: "osquarepole", name: "osquare", shortcut: null },
]

/** What is drawn at the two ends, "none" or the name of a shape */
export interface WithPoles {
	readonly poles: { readonly start: string; readonly end: string }
}

export const poles: Feature<WithPoles> = {
	fields: ["poles"],
	read(saved) {
		const read = readObject(saved.poles, "poles")
		const pole = (side: "start" | "end") => readChoice(read?.[side] ?? "none", poleChoices, `poles.${side}`)
		return { poles: { start: pole("start"), end: pole("end") } }
	},
	write({ poles: { start, end } }) {
		const saved = (key: string) => (key === "none" ? undefined : key)
		return start === "none" && end === "none" ? {} : { poles: compact({ start: saved(start), end: saved(end) }) }
	},
}

export function polesTikz({ poles: { start, end } }: WithPoles): string[] {
	if (start === "none" && end === "none") {
		return []
	}
	const [startShortcut, endShortcut] = [start, end].map(
		(key) => poleChoices.find((pole) => pole.key === key)?.shortcut
	)
	return [
		startShortcut != null && endShortcut != null ?
			`${startShortcut}-${endShortcut}`
		:	`bipole nodes={${start}}{${end}}`,
	]
}

let keysOfPoles: Set<string> | undefined

/** The options of a component which its poles read, e.g. `nodes width` that a pasted component keeps (keepLook.ts) */
function settingsOf(options: SavedOptions): string {
	keysOfPoles ??= new Set(poleChoices.slice(1).flatMap(({ key }) => keysRead("node", key, [])))
	return Object.entries(options)
		.filter(([key, value]) => keysOfPoles!.has(key) && isKnownDefault(key, value))
		.map(([key, value]) => tikzOption(key, value, false))
		.join(", ")
}

export interface DrawnPole {
	/** The same pole has the same key */
	key: string
	/** E.g. "circ" */
	name: string
	/** null if the drawing code can't draw it */
	drawing: NodeDrawing | null
	at: Vector
}

/**
 * @param lineWidth of the path in pt
 * @param options the saved options of the component
 * @param previous the poles of the last drawing: the ones that look the same aren't drawn again
 */
export function drawPoles(
	{ poles, scale, points }: WithPoles & { scale: number; points: readonly [Vector, Vector] },
	lineWidth: number,
	options: SavedOptions,
	previous: readonly DrawnPole[] = []
): DrawnPole[] {
	const settings = settingsOf(options)
	return [poles.start, poles.end].flatMap((name, index) => {
		if (name === "none") {
			return []
		}
		const key = JSON.stringify([index, name, scale, settings, lineWidth, documentOptions.defaults])
		const same = previous.find((pole) => pole.key === key)
		const drawing =
			same ?
				same.drawing
			:	(drawPole(name, null, scale, settings, lineWidth) ?? drawPole(name, null, scale, "", lineWidth))
		return [{ key, name, drawing, at: points[index] }]
	})
}

export function polesRows({ poles }: WithPoles): Row<WithPoles>[] {
	const row = (side: "start" | "end", label: string): Row<WithPoles> => ({
		type: "choice",
		id: `options:poles_${side}`,
		category: "options",
		label,
		value: poles[side],
		standard: "none",
		entries: poleChoices,
		set: (key) => ({ poles: { ...poles, [side]: key } }),
	})
	return [header("options", "Poles", "options:poles_header"), row("start", "Start"), row("end", "End")]
}
