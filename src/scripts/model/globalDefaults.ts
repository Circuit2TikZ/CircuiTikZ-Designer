import { isKnownDefault, tikzOption } from "../ctikz/optionSwitches.ts"
import type { PathSettings } from "./surroundings.ts"

/**
 * The global defaults of a circuit: `\ctikzset` keys without "circuitikz/" and their values, e.g. `{"voltage":
 * "american", "resistors/scale": 1.2}`. Only values that differ from CircuiTikZ's, with the package options the app
 * assumes (`documentOptions.package`), are in it. Also keys that this version doesn't know: they are saved again, but
 * not drawn or exported.
 */
export type Defaults = Readonly<Record<string, unknown>>

/** @param saved from a save file, so it can be anything */
export const readDefaults = (saved: unknown): Defaults =>
	typeof saved === "object" && saved !== null && !Array.isArray(saved) ? structuredClone(saved as Defaults) : {}

/** The known defaults as `\ctikzset` options, e.g. "voltage=american" */
export const ctikzsetOf = (defaults: Defaults): string[] =>
	Object.entries(defaults).flatMap(([key, value]) =>
		isKnownDefault(key, value) ? [tikzOption(key, value, false)] : []
	)

/** The values of the keys that the code of the app reads itself, the first one is CircuiTikZ's default */
export const PATH_SETTINGS: Record<keyof PathSettings, { key: string; values: [string, ...string[]] }> = {
	voltages: { key: "voltage", values: ["european", "american", "straight", "raised"] },
	voltageConvention: { key: "voltage dir", values: ["noold", "old", "RP", "EF"] },
	labelOrientation: { key: "label/align", values: ["smart", "rotate", "straight"] },
}

export function pathSettingsOf(defaults: Defaults): PathSettings {
	const valueOf = (setting: keyof PathSettings) => {
		const { key, values } = PATH_SETTINGS[setting]
		return values.find((value) => value === defaults[key]) ?? values[0]
	}
	return {
		voltages: valueOf("voltages"),
		voltageConvention: valueOf("voltageConvention"),
		labelOrientation: valueOf("labelOrientation"),
	}
}
