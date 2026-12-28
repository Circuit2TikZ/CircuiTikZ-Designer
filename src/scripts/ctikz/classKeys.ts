// Which components CircuiTikZ's class keys (`<class>/scale`, `<class>/thickness`, `<class>/fill`) change, for the global
// defaults dialog. The class of a component isn't enough: `inductors/fill` changes only one inductor, a double bipole
// reads `resistors/scale`, too, and a transistor `diodes/scale` with a body diode. No browser imports, the tests load it.
import { DEFAULTS, READ_KEYS, READS } from "../../generated/ctikz/components.ts"
import { LIBRARY } from "../../generated/ctikz/library.ts"
import { SHAPE_CLASSES } from "../../generated/ctikz/options.ts"
import { parseOption } from "../save/legacyOptions.ts"
import { classOf, documentOptions, prepareUpright } from "./nodeDrawing.ts"
import { tikzOption } from "./optionSwitches.ts"

type Component = (typeof LIBRARY)[number]

const SUFFIXES = ["scale", "thickness", "fill"]
/** Values that no component has by default */
const TEST_VALUES: Record<string, number | string> = { scale: 3.7, thickness: 3.7, fill: "red" }

export interface Affected {
	/** names of the components, those of the class first */
	always: string[]
	/** names of the components which a key changes only with one of their options, e.g. `bodydiode` */
	withOption: string[]
}

/** The components that each class key changes. Keys without any are left out. */
export function classKeyComponents(): Map<string, Affected> {
	const classes = new Set(LIBRARY.map((component) => classOf(component.type, component.id, [])).filter(Boolean))
	const keys = [...classes].flatMap((name) => SUFFIXES.map((suffix) => `${name}/${suffix}`))
	const result = new Map<string, Affected>()
	// the document's options are left out for the moment, nothing else runs in between
	const { preset, defaults } = documentOptions
	documentOptions.preset = documentOptions.defaults = ""
	try {
		for (const component of LIBRARY) {
			// CircuiTikZ doesn't have every key for every class, e.g. no fill for batteries
			const open = new Set(keys.filter((key) => DEFAULTS[key] !== undefined))
			const options = [...component.options, ...component.choices.flatMap((choice) => choice.options)]
			for (const option of [undefined, ...options]) {
				const written = option ? [tikzOption(...parseOption(option.name), component.type === "node")] : []
				for (const key of changingKeys(component, written, open)) {
					open.delete(key)
					const affected = result.get(key) ?? { always: [], withOption: [] }
					affected[option ? "withOption" : "always"].push(component.name)
					result.set(key, affected)
				}
			}
		}
	} finally {
		documentOptions.preset = preset
		documentOptions.defaults = defaults
	}
	const classOfName = new Map(LIBRARY.map(({ type, id, name }) => [name, classOf(type, id, [])]))
	for (const [key, { always }] of result) {
		const isOther = (name: string) => +(`${classOfName.get(name)}` !== key.slice(0, key.lastIndexOf("/")))
		always.sort((a, b) => isOther(a) - isOther(b))
	}
	return result
}

const thicknessKeys = new Map<string, string | undefined>()

/**
 * The key for how thick the lines of a symbol are, relative to the line width, e.g. `resistors/thickness`. Undefined if
 * CircuiTikZ has none that changes it, e.g. for poles and varcaps.
 */
export function thicknessKey(type: "node" | "path", id: string): string | undefined {
	const cacheKey = `${type} ${id}`
	if (!thicknessKeys.has(cacheKey)) {
		const key = `${classOf(type, id, [])}/thickness`
		const changes = DEFAULTS[key] !== undefined && changingKeys({ type, id }, [], new Set([key])).length > 0
		thicknessKeys.set(cacheKey, changes ? key : undefined)
	}
	return thicknessKeys.get(cacheKey)
}

const thicknesses = new Map<string, number>()

/**
 * The thickness of a symbol that sets none itself, with the options of the document. Without a value for the class it is
 * the one of a group of shapes, e.g. `tripoles/thickness`: the value which changes nothing if the class has it. A few
 * shapes have lines of several thicknesses, then it is CircuiTikZ's usual 2.
 *
 * @param options other options of the component
 */
export function symbolThickness(type: "node" | "path", id: string, options: string[] = []): number {
	const cacheKey = JSON.stringify([type, id, options, documentOptions])
	let result = thicknesses.get(cacheKey)
	if (result === undefined) {
		result = findThickness(type, id, options)
		if (thicknesses.size > 10000) {
			thicknesses.clear()
		}
		thicknesses.set(cacheKey, result)
	}
	return result
}

function findThickness(type: "node" | "path", id: string, options: string[]): number {
	const usual = 2
	const key = thicknessKey(type, id)
	const prepared = prepareUpright(type, id, options) ?? prepareUpright(type, id)
	if (!key || !prepared) {
		return usual
	}
	const { params, shape } = prepared
	// a value from the options is a text
	if (params[key] !== "none") {
		return Number(params[key])
	}
	const candidates = (READS[shape] ?? [])
		.map((i) => READ_KEYS[i])
		.filter((read) => read.endsWith("/thickness"))
		.map((read) => params[read])
		.filter((value) => typeof value === "number")
	const draw = () => JSON.stringify(prepared.draw(() => ({ w: 5, h: 5, d: 0 })))
	const drawn = draw()
	const found = [...new Set([...candidates, usual])].find((value) => {
		params[key] = value
		return draw() === drawn
	})
	return found ?? usual
}

function changingKeys(component: Pick<Component, "type" | "id">, options: string[], keys: Set<string>): string[] {
	const prepared = prepareUpright(component.type, component.id, options)
	if (!prepared) {
		return []
	}
	const reads = new Set((READS[prepared.shape] ?? []).map((i) => READ_KEYS[i]))
	const ownClass = SHAPE_CLASSES[prepared.shape]
	// preparing a shape takes most of the time, so the keys are changed in the prepared one
	const { params } = prepared
	const draw = () => JSON.stringify(prepared.draw(() => ({ w: 5, h: 5, d: 0 })))
	const unchanged = draw()
	return [...keys].filter((key) => {
		const suffix = key.slice(key.lastIndexOf("/") + 1)
		if (!reads.has(key) && key !== `${ownClass}/${suffix}`) {
			return false
		}
		const value = params[key]
		params[key] = TEST_VALUES[suffix]
		const changed = draw() !== unchanged
		params[key] = value
		return changed
	})
}
