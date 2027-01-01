// Which components change with the voltage convention (`voltage dir`). It applies to the whole picture, so a component
// from elsewhere can't keep it (see keepLook.ts). No browser imports, so the tests can load it.
import type { OptionValue } from "../save/legacyOptions.ts"
import { drawCurrent, drawVoltage, placePath, voltageDefaults, type VoltageOptions } from "./annotations.ts"
import { isKnownDefault, tikzOption } from "./optionSwitches.ts"

/** A component as it is saved, the fields that matter here */
type Saved = {
	type: string
	id?: string
	mirror?: boolean
	invert?: boolean
	options?: Record<string, unknown>
	voltage?: { style?: string; pos?: string; dir?: string }
	current?: { backwards?: boolean; start?: boolean; below?: boolean }
	components?: Saved[]
}

/** Any size will do: only the difference between two drawings matters */
const TEXT = { w: 10, h: 7, d: 0 }
const FONT = { size: 10, baselineskip: 12 }
const END = { x: 100, y: 0 }

/**
 * Counts the components, also in groups, whose voltage or current is drawn differently with another convention. An
 * american voltage of a resistor, for example, is the same with all of them, a european one isn't.
 *
 * @param style the global voltage style
 */
export function countChangedByConvention(components: unknown[], from: string, to: string, style = "european"): number {
	let count = 0
	for (const component of components as Saved[]) {
		if (component.type === "group") {
			count += countChangedByConvention(component.components ?? [], from, to, style)
		} else if (component.type === "path" && component.id && (component.voltage || component.current)) {
			const { id } = component
			if (drawAnnotations(id, component, from, style) !== drawAnnotations(id, component, to, style)) {
				count++
			}
		}
	}
	return count
}

function drawAnnotations(id: string, component: Saved, voltageConvention: string, style: string): string {
	const { mirror = false, invert = false, options, voltage, current } = component
	const names = Object.entries(options ?? {})
		.filter(([key, value]) => isKnownDefault(key, value))
		.map(([key, value]) => tikzOption(key, value as OptionValue, false))
	const path = placePath(id, names, END, { mirror, invert, scale: 1, voltageConvention })
	if (!path) {
		return ""
	}
	const voltageOptions: VoltageOptions = {
		style: (voltage?.style ?? style) as VoltageOptions["style"],
		position: (voltage?.pos ?? "") as VoltageOptions["position"],
		direction: (voltage?.dir ?? "") as VoltageOptions["direction"],
		settings: {},
	}
	const backward = voltage !== undefined && voltageDefaults(path, voltageOptions).backward
	return JSON.stringify([
		voltage && drawVoltage(path, voltageOptions, TEXT, FONT),
		current &&
			drawCurrent(
				path,
				{ backward: current.backwards, before: current.start, below: current.below ?? false },
				backward,
				TEXT,
				FONT
			),
	])
}
