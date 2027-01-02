import {
	type VoltageAnnotation,
	drawVoltage,
	type PlacedPath,
	voltageDefaults,
	type VoltageOptions,
	voltageSetting,
} from "../../ctikz/annotations.ts"
import {
	compact,
	type Feature,
	readChoice,
	readNumber,
	readObject,
	readOptional,
	readText,
	type SavedFields,
} from "../feature.ts"
import { type ChoiceEntry, header, MAX_FACTOR, type Row } from "../rows.ts"
import type { Surroundings } from "../surroundings.ts"
import { tikzValue } from "../tikz.ts"

/** The voltage of a path component. A number that is null and an empty choice follow the global defaults. */
export interface Voltage {
	/** LaTeX code, with formulas in $ signs. The component has no voltage if it is empty. */
	readonly label: string
	/** How far its arrow bumps away from the component */
	readonly bump: number | null
	/** `distance from node` */
	readonly dist: number | null
	readonly shift: number | null
	/** ">" forward, "<" backward */
	readonly dir: string
	/** "_" below, "^" above */
	readonly pos: string
	readonly style: string
}

export interface WithVoltage {
	readonly voltage: Voltage
}

const directions: ChoiceEntry[] = [
	{ key: "", name: "default" },
	{ key: ">", name: "forward" },
	{ key: "<", name: "backward" },
]
const positions: ChoiceEntry[] = [
	{ key: "", name: "default" },
	{ key: "_", name: "below" },
	{ key: "^", name: "above" },
]
const styles: ChoiceEntry[] = [
	{ key: "", name: "default" },
	{ key: "american", name: "american" },
	{ key: "raised", name: "raised" },
	{ key: "straight", name: "straight" },
	{ key: "european", name: "european" },
]

export const voltage: Feature<WithVoltage> = {
	fields: ["voltage"],
	read(saved) {
		const read: SavedFields = readObject(saved.voltage, "voltage") ?? { label: "" }
		const number = (key: string) => readOptional(read[key], `voltage.${key}`, readNumber)
		return {
			voltage: {
				label: readText(read.label, "voltage.label"),
				bump: number("bump"),
				dist: number("dist"),
				shift: number("shift"),
				dir: readChoice(read.dir || "", directions, "voltage.dir"),
				pos: readChoice(read.pos || "", positions, "voltage.pos"),
				style: readChoice(read.style || "", styles, "voltage.style"),
			},
		}
	},
	write({ voltage: { label, bump, dist, shift, dir, pos, style } }) {
		return label === "" ?
				{}
			:	{
					voltage: compact({
						label,
						bump: bump ?? undefined,
						dist: dist ?? undefined,
						shift: shift ?? undefined,
						dir: dir || undefined,
						pos: pos || undefined,
						style: style || undefined,
					}),
				}
	},
}

/**
 * The CircuiTikZ keys of the numbers and their values without a global default. They depend on the component: some have
 * keys of their own.
 *
 * @param symbol the path style
 */
const settingsOf = (symbol: string) => ({
	dist: voltageSetting(symbol, "distance from node"),
	bump: voltageSetting(symbol, "bump b"),
	shift: { key: "voltage/shift", defaultValue: 0 },
})

function optionsOf({ voltage }: WithVoltage, symbol: string, { settings }: Surroundings): VoltageOptions {
	const own = Object.entries(settingsOf(symbol)).flatMap(([name, { key }]) => {
		const value = voltage[name as "dist" | "bump" | "shift"]
		return value === null ? [] : [[key, value] as const]
	})
	return {
		style: (voltage.style || settings.voltages) as VoltageOptions["style"],
		position: voltage.pos as VoltageOptions["position"],
		direction: voltage.dir as VoltageOptions["direction"],
		settings: Object.fromEntries(own),
	}
}

/** Null if there is none. The positions are relative to the start of the path. */
export function drawPathVoltage(
	data: WithVoltage,
	symbol: string,
	path: PlacedPath,
	surroundings: Surroundings
): VoltageAnnotation | null {
	const { label } = data.voltage
	return label === "" ? null : (
			drawVoltage(
				path,
				optionsOf(data, symbol, surroundings),
				surroundings.measure.label(label),
				surroundings.font
			)
		)
}

/** Whether there is a voltage that is drawn backward. It changes the default direction of the current. */
export const voltageIsBackward = ({ voltage }: WithVoltage, path: PlacedPath): boolean =>
	voltage.label !== "" &&
	voltageDefaults(path, {
		position: voltage.pos as VoltageOptions["position"],
		direction: voltage.dir as VoltageOptions["direction"],
	}).backward

export function voltageTikz({ voltage }: WithVoltage, symbol: string): string[] {
	const { label, pos, dir, style } = voltage
	if (label === "") {
		return []
	}
	// a value the component sets is written even if it is CircuiTikZ's: the global defaults may differ
	const numbers = Object.entries(settingsOf(symbol)).flatMap(([name, { key }]) => {
		const value = voltage[name as "dist" | "bump" | "shift"]
		return value === null ? [] : [`${key}=${value}`]
	})
	return [`v${pos}${dir}=${tikzValue(label)}`, ...numbers, ...(style ? [`voltage=${style}`] : [])]
}

/** @param path for what the global defaults are, null if CircuiTikZ doesn't know the component */
export function voltageRows({ voltage }: WithVoltage, symbol: string, path: PlacedPath | null): Row<WithVoltage>[] {
	const change = (values: Partial<Voltage>) => ({ voltage: { ...voltage, ...values } })
	const settings = settingsOf(symbol)
	const choice = (name: "style" | "pos" | "dir", id: string, label: string, entries: ChoiceEntry[]) =>
		({
			type: "choice",
			id: `voltage:${id}`,
			category: "voltage",
			label,
			value: voltage[name],
			standard: "",
			entries,
			set: (key) => change({ [name]: key }),
		}) satisfies Row<WithVoltage>
	const number = (
		name: "bump" | "dist" | "shift",
		id: string,
		label: string,
		[min, max]: [number, number],
		typed: [number, number],
		tooltip?: string
	) =>
		({
			type: "defaultNumber",
			id: `voltage:${id}`,
			category: "voltage",
			label,
			tooltip,
			value: voltage[name],
			inherited: path?.setting(settings[name].key) ?? settings[name].defaultValue,
			slider: { min, max, step: 0.1 },
			typed: { min: typed[0], max: typed[1] },
			set: (value) => change({ [name]: value }),
		}) satisfies Row<WithVoltage>
	return [
		header("voltage", "Voltage label", "voltage:header"),
		{
			type: "labelText",
			id: "voltage:label",
			category: "voltage",
			label: "Voltage",
			value: voltage.label,
			set: (label) => change({ label }),
		},
		choice("style", "style", "Style", styles),
		choice("pos", "position", "Position", positions),
		choice("dir", "direction", "Direction", directions),
		number(
			"bump",
			"bump",
			"Bump",
			[0, 5],
			[-MAX_FACTOR, MAX_FACTOR],
			"How much the voltage arrow should bump away from the component"
		),
		// at 1, both ends are at the nodes: CircuiTikZ has no direction to move the voltage away from the line
		number(
			"dist",
			"distance",
			"Node distance",
			[0, 0.99],
			[0, 0.99],
			"How far away from the component the voltage arrow should start/end"
		),
		number("shift", "shift", "Voltage shift", [-1, 2], [-MAX_FACTOR, MAX_FACTOR]),
	]
}
