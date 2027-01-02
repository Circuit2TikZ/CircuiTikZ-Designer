import type { AnyComponent } from "../model/kinds/components.ts"
import { writeComponent } from "../model/kinds/components.ts"
import type { Component } from "../model/component.ts"
import type { SavedComponent, SaveFile } from "./saveFile.ts"
import { currentSaveVersion } from "./saveVersion.ts"

/** What belongs to the circuit, but not to one of its components */
export interface CircuitSettings {
	/**
	 * The global defaults: CircuiTikZ keys and their values. Also keys that this version doesn't know, e.g. from a newer
	 * one: they are saved again, but not exported.
	 */
	readonly defaults: Readonly<Record<string, unknown>>
	/** The font size of the LaTeX document in pt */
	readonly baseFontSize: 10 | 11 | 12
	/** Settings of the save file that this version doesn't use. They are saved again. */
	readonly unknown: Readonly<Record<string, unknown>>
}

export const DEFAULT_SETTINGS: CircuitSettings = { defaults: {}, baseFontSize: 10, unknown: {} }

/** The content of a circuit, which is never changed: a change makes a new one */
export interface Circuit {
	readonly components: readonly Component[]
	readonly settings: CircuitSettings
}

/** The settings in a save file. Only what differs from the default is in it. */
export function writeSettings({ settings: { baseFontSize, unknown, defaults } }: Pick<Circuit, "settings">) {
	return {
		settings: {
			...structuredClone(unknown),
			...(baseFontSize !== DEFAULT_SETTINGS.baseFontSize && { baseFontSize }),
		},
		...(Object.keys(defaults).length > 0 && { defaults: structuredClone(defaults) }),
	}
}

/** The save file of a circuit, as an object */
export const writeCircuit = (circuit: Circuit): SaveFile => ({
	version: currentSaveVersion,
	...writeSettings(circuit),
	components: circuit.components.map(
		(component) => writeComponent(component as AnyComponent) as unknown as SavedComponent
	),
})
