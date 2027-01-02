import { DEFAULTS } from "../../../generated/ctikz/components"
import { LIBRARY } from "../../../generated/ctikz/library"
import { ANNOTATION_SETTINGS } from "../../../generated/ctikz/options"
import { type Affected, classKeyComponents } from "../../ctikz/classKeys"
import { circuitikzValue, keysRead } from "../../ctikz/nodeDrawing"
import type { LibraryComponent } from "../../ctikz/library"
import { isKnownDefault, offValue, valueName } from "../../ctikz/optionSwitches"
import { choiceTargets, choiceValues, circuitikzChoiceValue, STYLE_CHOICES } from "../../ctikz/styleChoices"
import { PATH_SETTINGS } from "../../model/globalDefaults"
import type { PathSettings } from "../../model/surroundings"
import { type OptionValue, parseOption } from "../../save/legacyOptions"

/** One key of `\ctikzset`, and how the dialog shows it */
export type DefaultField = { key: string; label: string; hint?: string } &
	/** Null if CircuiTikZ has none: the thickness of a class then is the one of e.g. all bipoles */
	(
		| { type: "number"; circuitikz: number | null; min: number; max: number }
		| { type: "color"; circuitikz: string }
		/** CircuiTikZ has it off */
		| { type: "switch"; onValue: OptionValue }
		| {
				type: "choice"
				circuitikz?: OptionValue
				values: ReadonlyMap<OptionValue, string>
				/** A component that shows what the values look like */
				sample?: LibraryComponent
		  }
	)
export interface FieldGroup {
	title: string
	note?: string
	fields: DefaultField[]
}

/** Keys of the whole document with a number, and what they do */
const DOCUMENT_NUMBERS: { key: string; label: string; hint: string }[] = [
	{ key: "bipoles/thickness", label: "Bipole line thickness", hint: "relative to the line width" },
	{ key: "tripoles/thickness", label: "Tripole line thickness", hint: "relative to the line width" },
	{ key: "quadpoles/thickness", label: "Quadpole line thickness", hint: "relative to the line width" },
	{ key: "multipoles/thickness", label: "Multipole line thickness", hint: "relative to the line width" },
	{ key: "current arrow scale", label: "Current arrow scale", hint: "a larger value makes the arrows smaller" },
	{ key: "nodes width", label: "Pole size", hint: "relative to the length of a bipole" },
]
/** Keys of the voltages and currents of path components, see annotations.ts */
const ANNOTATION_NUMBERS: { key: string; label: string; hint: string }[] = [
	{
		key: "voltage/shift",
		label: "Voltage shift",
		hint: "moves the voltage away from the line, 1 is twice the distance",
	},
	{ key: "voltage/distance from node", label: "Voltage distance from the ends", hint: "of the line" },
	{
		key: "voltage/distance from line",
		label: "Voltage distance from the line",
		hint: "relative to the bipole length",
	},
	{ key: "voltage/bump a", label: "Voltage bump of sources", hint: "how far the voltage of a source is from it" },
	{ key: "voltage/bump b", label: "Bump of curved voltages", hint: "how much a European voltage arrow bends" },
	{ key: "voltage/european label distance", label: "European label distance", hint: "of the voltage label" },
	{ key: "voltage/american label distance", label: "American label distance", hint: "of the voltage label" },
	{ key: "voltage/straight label distance", label: "Straight label distance", hint: "of the voltage label" },
	{ key: "current/distance", label: "Current arrow position", hint: "along the line beside the symbol" },
]

// `bipoles/length` isn't offered: a scaled path component writes its own length, so a global one wouldn't scale it

/**
 * The range of a number, by its key or the end of it. Outside of them LaTeX fails (a scale of 0, transistors at 10), an
 * arrow gets longer than its line (a small arrow scale), or CircuiTikZ has no direction left to place a voltage (a
 * distance of 1 from the ends).
 */
const LIMITS: Record<string, [min: number, max: number]> = {
	"scale": [0.1, 5],
	"thickness": [0, 20],
	"current arrow scale": [4, 100],
	"nodes width": [0.01, 1],
	"voltage/shift": [-10, 10],
	"voltage/distance from node": [0, 0.99],
	"voltage/distance from line": [0, 5],
	"voltage/bump a": [0.1, 10],
	"voltage/bump b": [0, 10],
	"voltage/european label distance": [-10, 10],
	"voltage/american label distance": [-10, 10],
	"voltage/straight label distance": [-10, 10],
	"current/distance": [0, 1],
}

const DOCUMENT_COLORS: { key: string; label: string }[] = [{ key: "open poles fill", label: "Fill of open poles" }]

const limitsOf = (key: string) => LIMITS[key] ?? LIMITS[key.slice(key.lastIndexOf("/") + 1)]

function numberField(key: string, label: string, hint = ""): DefaultField {
	const [min, max] = limitsOf(key)
	const range = `${min} to ${max}`
	const circuitikz = DEFAULTS[key] ?? ANNOTATION_SETTINGS[key]
	return {
		type: "number",
		key,
		label,
		circuitikz: typeof circuitikz === "number" ? circuitikz : null,
		min,
		max,
		hint: hint ? `${range}, ${hint}` : range,
	}
}
const colorField = (key: string, label: string, hint?: string): DefaultField => ({
	type: "color",
	key,
	label,
	hint,
	circuitikz: String(DEFAULTS[key]),
})

function pathChoice(setting: keyof PathSettings, label: string, names: Record<string, string>): DefaultField {
	const { key, values } = PATH_SETTINGS[setting]
	return {
		type: "choice",
		key,
		label,
		circuitikz: values[0],
		values: new Map(values.map((value) => [value, names[value]])),
	}
}

export const DOCUMENT_GROUPS: FieldGroup[] = [
	{
		title: "Voltages and labels",
		fields: [
			pathChoice("voltages", "Voltage style", {
				american: "American",
				european: "European",
				straight: "Straight",
				raised: "Raised",
			}),
			pathChoice("voltageConvention", "Voltage direction convention", {
				old: "Old",
				RP: "RP",
				EF: "EF",
				noold: "No old",
			}),
			pathChoice("labelOrientation", "Label orientation", {
				smart: "Smart",
				rotate: "Rotated",
				straight: "Straight",
			}),
		],
	},
	{ title: "Sizes", fields: DOCUMENT_NUMBERS.map(({ key, label, hint }) => numberField(key, label, hint)) },
	{
		title: "Placement of voltages and currents",
		note:
			"A component that sets a value in its properties keeps it. Some components have values of their own in " +
			"CircuiTikZ, e.g. the generic bipoles for the distance from the ends: they keep them, too.",
		fields: ANNOTATION_NUMBERS.map(({ key, label, hint }) => numberField(key, label, hint)),
	},
	{ title: "Colors", fields: DOCUMENT_COLORS.map(({ key, label }) => colorField(key, label)) },
]

/** CircuiTikZ's class of components. A key is missing if it changes nothing, e.g. the fill of batteries. */
export interface ComponentClass {
	name: string
	/** Some of them, and all */
	examples: string
	components: string
	fields: { scale?: DefaultField; thickness?: DefaultField; fill?: DefaultField }
}

/** In alphabetical order. The last one is "default", which has the shapes without a class. */
export function componentClasses(): ComponentClass[] {
	const affected = classKeyComponents()
	const names = [...new Set([...affected.keys()].map((key) => key.slice(0, key.lastIndexOf("/"))))].sort(
		(a, b) => Number(a === "default") - Number(b === "default") || a.localeCompare(b)
	)
	return names.map((name) => {
		const field = (suffix: string, create: typeof numberField | typeof colorField) => {
			const key = `${name}/${suffix}`
			return affected.has(key) ? create(key, key, `for ${listComponents(affected.get(key))}`) : undefined
		}
		// every component that has a thickness or a fill has a scale, too
		const all = affected.get(`${name}/scale`)
		const isLonger = all.always.length + all.withOption.length > 4
		return {
			name,
			examples: all.always.slice(0, 4).join(", ") + (isLonger ? ", …" : ""),
			components: listComponents(all),
			fields: {
				scale: field("scale", numberField),
				thickness: field("thickness", numberField),
				fill: field("fill", colorField),
			},
		}
	})
}

function listComponents({ always, withOption }: Affected): string {
	return [always.join(", "), withOption.length > 0 ? `with some options: ${withOption.join(", ")}` : ""]
		.filter(Boolean)
		.join("; ")
}

/** The options of the library components that CircuiTikZ can switch off again, and styles, by the groups of the library */
export function optionGroups(): FieldGroup[] {
	type Entry = { field: DefaultField; values?: Map<OptionValue, string>; components: string[] }
	const groups = new Map<string, Entry[]>()
	const byKey = new Map<string, Entry>()
	const add = (group: string, entry: Entry) => {
		byKey.set(entry.field.key, entry)
		groups.set(group, [...(groups.get(group) ?? []), entry])
	}
	for (const component of LIBRARY) {
		for (const option of component.options) {
			const [key, onValue] = parseOption(option.name)
			if (offValue(option.name) === undefined || !isKnownDefault(key, onValue)) continue
			const known = byKey.get(key)
			if (known) known.components.push(component.name)
			else {
				const field: DefaultField = { type: "switch", key, onValue, label: option.displayName ?? key }
				add(component.group, { field, components: [component.name] })
			}
		}
		for (const choice of component.choices) {
			const parsed = choice.options.map((option) => parseOption(option.name))
			const key = parsed[0]?.[0]
			if (!choice.selectNone || parsed.some(([other, value]) => other !== key || typeof value === "boolean"))
				continue
			let entry = byKey.get(key)
			if (!entry) {
				const values = new Map<OptionValue, string>()
				const circuitikz = circuitikzValue(component.type, component.id, key)
				entry = {
					field: { type: "choice", key, label: choice.displayName, circuitikz, values, sample: component },
					values,
					components: [],
				}
				add(component.group, entry)
			}
			entry.components.push(component.name)
			choice.options.forEach((option, i) => {
				entry.values.set(parsed[i][1], option.displayName ?? String(parsed[i][1]))
			})
		}
	}
	// a style goes into the group with most of the components it changes, e.g. the thyristor style into Diodes
	for (const { key, label } of STYLE_CHOICES) {
		const { params, shapes } = choiceTargets(key)
		const affected = LIBRARY.filter(
			({ type, id }) => shapes.has(id) || keysRead(type, id, []).some((read) => params.has(read))
		)
		const counts = Map.groupBy(affected, ({ group }) => group)
		const group = [...counts].sort(([, a], [, b]) => b.length - a.length)[0]?.[0]
		if (!group) continue
		const values = new Map(choiceValues(key).map((value) => [value, valueName(key, value)]))
		const field: DefaultField = {
			type: "choice",
			key,
			label,
			circuitikz: circuitikzChoiceValue(key),
			values,
			sample: affected.find(({ group: of }) => of === group),
		}
		add(group, { field, components: affected.map(({ name }) => name) })
	}
	const order = [...new Set(LIBRARY.map(({ group }) => group))]
	return [...groups]
		.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
		.map(([title, entries]) => ({
			title,
			fields: entries.map(({ field, components }) => ({ ...field, hint: `for ${components.join(", ")}` })),
		}))
}
