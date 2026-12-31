// Components keep their look when they come from somewhere with other global defaults: copy and paste between tabs,
// loading a file into an open circuit and the TikZ import with `\ctikzset`. The values of the source that differ
// from the target's are written into the components that read them. No browser imports, so the tests can load it.
import { DEFAULTS } from "../../generated/ctikz/components.ts"
import { ANNOTATION_SETTINGS, OPTIONS } from "../../generated/ctikz/options.ts"
import { circuitikzValue, classOf, keysRead } from "./nodeDrawing.ts"
import { isKnownDefault, tikzOption } from "./optionSwitches.ts"
import { OPEN_KEY } from "./optstore.ts"
import { choiceTargets, circuitikzChoiceValue, isStyleChoice } from "./styleChoices.ts"
import type { OptionValue } from "../save/legacyOptions.ts"

type Defaults = Record<string, unknown>

/** A component as it is saved, the fields that matter here */
type Saved = {
	type: string
	id?: string
	options?: Record<string, unknown>
	voltage?: { style?: string; shift?: number; dist?: number; bump?: number }
	current?: { dist?: number }
	poles?: { start?: string; end?: string }
	components?: Saved[]
}

/** CircuiTikZ's values with the package options the app assumes (`documentOptions.package`) */
const PACKAGE_DEFAULTS: Record<string, string> = {
	"voltage": "european",
	"voltage dir": "noold",
	"label/align": "smart",
}

/**
 * Keys which the app draws for the whole picture only: a component can't keep them. The app's voltage styles are a
 * field of the component, the others are written into its options.
 */
export const DOCUMENT_ONLY_KEYS = ["voltage dir", "label/align"]
const VOLTAGE_STYLES = ["american", "european", "straight", "raised"]

/** The voltage settings which are fields of the component, and the field */
const VOLTAGE_FIELDS: Record<string, "shift" | "dist" | "bump"> = {
	"voltage/shift": "shift",
	"voltage/distance from node": "dist",
	"voltage/bump b": "bump",
}

/** Other keys of voltages and currents, see annotations.ts */
const VOLTAGE_KEYS = new Set(Object.keys(ANNOTATION_SETTINGS).filter((key) => key.startsWith("voltage/")))
const ARROW_KEYS = new Set(["current arrow scale"])

/**
 * Writes the global defaults of the source that differ from the target's into copies of the components, if they read
 * them and don't set them already. Unknown keys are left out.
 *
 * @returns the components, and the keys which differ but which the components can't keep (`voltage dir`)
 */
export function keepLook<T>(
	components: T[],
	source: Defaults = {},
	target: Defaults = {}
): { components: T[]; notKept: string[] } {
	const keys = [...new Set([...Object.keys(source), ...Object.keys(target)])].filter(
		(key) =>
			!sameValue(source[key], target[key]) &&
			(source[key] === undefined || isKnownDefault(key, source[key])) &&
			(target[key] === undefined || isKnownDefault(key, target[key]))
	)
	const notKept = new Set<string>(keys.filter((key) => DOCUMENT_ONLY_KEYS.includes(key)))
	if (keys.length === notKept.size) {
		return { components, notKept: [...notKept] }
	}
	const copies = components.map((component) => structuredClone(component))
	const visit = (component: Saved) => {
		if (component.type === "group") {
			component.components?.forEach(visit)
		} else if ((component.type === "node" || component.type === "path") && component.id) {
			for (const key of keys) {
				if (!DOCUMENT_ONLY_KEYS.includes(key) && !keep(component, key, source[key])) {
					notKept.add(key)
				}
			}
		}
	}
	copies.forEach((component) => visit(component as Saved))
	return { components: copies, notKept: [...notKept] }
}

/**
 * Writes the source's value of a key into a component which reads it and doesn't set it.
 *
 * @returns false if the component reads the key but the value can't be written
 */
function keep(component: Saved, key: string, sourceValue: unknown): boolean {
	if (!affects(component, key)) {
		return true
	}
	const value = (sourceValue as OptionValue | undefined) ?? circuitikzDefault(component, key)
	if (value === undefined) {
		return false
	}
	if (component.type === "path" && component.voltage) {
		if (key === "voltage") {
			if (!VOLTAGE_STYLES.includes(String(value))) {
				return false
			}
			component.voltage.style ??= String(value)
			return true
		}
		const field = VOLTAGE_FIELDS[key]
		// some components have a value of their own, e.g. `bipoles/generic/voltage/distance from node`: then the
		// global one isn't read
		if (field) {
			component.voltage[field] ??= Number(value)
			return true
		}
	}
	if (key === "current/distance" && component.type === "path" && component.current) {
		component.current.dist ??= Number(value)
		return true
	}
	component.options ??= {}
	if (!(key in component.options)) {
		component.options[key] = value
	}
	return true
}

/** Whether a key belongs into the options of a component: its drawing reads it, and it has no field of its own */
export function keptAsOption(component: Saved, key: string): boolean {
	const hasField = key === "voltage" || key === "current/distance" || key in VOLTAGE_FIELDS
	// also parameters of the drawing, but keys of TikZ
	const isTikz = ["color", "lineWidth", "name", "dashed"].includes(key)
	return !hasField && !isTikz && !DOCUMENT_ONLY_KEYS.includes(key) && affects(component, key)
}

/** Whether the drawing of a component reads a key */
function affects(component: Saved, key: string): boolean {
	const type = component.type as "node" | "path"
	const name = component.id ?? ""
	if (component.options && key in component.options) {
		return false
	}
	if (type === "path") {
		const { voltage, current } = component
		if (key === "voltage") {
			return voltage !== undefined && !voltage.style
		}
		if (VOLTAGE_KEYS.has(key)) {
			const field = VOLTAGE_FIELDS[key]
			return (
				voltage !== undefined && !hasOwnVoltageKey(component, key) && (!field || voltage[field] === undefined)
			)
		}
		if (key === "current/distance") {
			return current !== undefined && current.dist === undefined
		}
		// some symbols draw the arrow themselves, e.g. american current sources: they are found below
		if (ARROW_KEYS.has(key) && (voltage !== undefined || current !== undefined)) {
			return true
		}
	}
	const written = Object.entries(component.options ?? {})
		.filter(([option, value]) => isKnownDefault(option, value))
		.map(([option, value]) => tikzOption(option, value as OptionValue, type === "node"))
	const reads = new Set(keysRead(type, name, written))
	if (type === "path") {
		for (const pole of [component.poles?.start, component.poles?.end]) {
			if (pole && pole !== "none") {
				keysRead("node", pole, []).forEach((read) => reads.add(read))
			}
		}
	}
	if (reads.has(key) || (OPEN_KEY.test(key) && reads.has("multipoles/muxdemux/NL"))) {
		return true
	}
	const shapeClass = classOf(type, name, written)
	if (shapeClass && new RegExp(`^${escape(shapeClass)}/(scale|thickness|fill)$`).test(key)) {
		return true
	}
	const handler = OPTIONS.handlers[`/tikz/circuitikz/${key}`]
	if (handler?.choice) {
		const { params, shapes } = choiceTargets(key)
		return shapes.has(name) || [...params].some((param) => reads.has(param))
	}
	return Object.keys(handler?.set ?? {}).some((param) => reads.has(param))
}

/**
 * Whether CircuiTikZ has a value of the component's own for a voltage setting, e.g. `bipoles/generic/voltage/bump b`:
 * then it doesn't read the global one (see the `setting` of drawVoltage)
 */
function hasOwnVoltageKey(component: Saved, key: string): boolean {
	const kind = OPTIONS.handlers[`/tikz/${component.id}`]?.path?.replace(/shape$/, "")
	return kind !== undefined && `bipoles/${kind}/${key}` in ANNOTATION_SETTINGS
}

/** CircuiTikZ's value of a key, undefined if it isn't known */
function circuitikzDefault(component: Saved, key: string): OptionValue | undefined {
	if (key in PACKAGE_DEFAULTS) {
		return PACKAGE_DEFAULTS[key]
	}
	if (isStyleChoice(key)) {
		return circuitikzChoiceValue(key)
	}
	const handler = OPTIONS.handlers[`/tikz/circuitikz/${key}`]
	if (handler?.choice) {
		return circuitikzValue(component.type as "node" | "path", component.id ?? "", key)
	}
	if (key in ANNOTATION_SETTINGS) {
		return ANNOTATION_SETTINGS[key]
	}
	const value = DEFAULTS[key]
	if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
		return value
	}
	// the options that the panel switches are off in CircuiTikZ (`rotated instruments`)
	return handler ? false : undefined
}

function sameValue(a: unknown, b: unknown): boolean {
	return a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b))
}

function escape(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
