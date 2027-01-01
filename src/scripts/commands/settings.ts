import { isKnownDefault } from "../ctikz/optionSwitches.ts"
import type { OptionValue } from "../save/legacyOptions.ts"
import { DEFAULT_SETTINGS } from "../save/writeCircuit.ts"
import type { CircuitDocument } from "../state/circuitDocument.ts"

/** The value of a global default, undefined if it has CircuiTikZ's */
export function defaultOf({ settings }: CircuitDocument, key: string): OptionValue | undefined {
	const value = settings.defaults[key]
	return typeof value === "boolean" || typeof value === "number" || typeof value === "string" ? value : undefined
}

/** @param value undefined for CircuiTikZ's default, which isn't saved */
export function setDefault(document: CircuitDocument, key: string, value: OptionValue | undefined) {
	const { [key]: _, ...others } = document.settings.defaults
	document.updateSettings({
		defaults: value === undefined ? others : { ...document.settings.defaults, [key]: value },
	})
}

/** Everything in the dialog is as in a new circuit. Defaults that this version doesn't know aren't in it, they are kept. */
export function resetDefaults(document: CircuitDocument) {
	const unknown = Object.entries(document.settings.defaults).filter(([key, value]) => !isKnownDefault(key, value))
	document.updateSettings({
		defaults: Object.fromEntries(unknown),
		baseFontSize: DEFAULT_SETTINGS.baseFontSize,
	})
}
