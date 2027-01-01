// usage: node src/library.ts
// Generates the component list of the app, src/generated/ctikz/library.ts, from the CircuiTikZ manual, the generated
// drawing code and library.jsonc, which has the names, groups, pins and options that the app wants to be different.
// src/app.ts runs it, too. On its own after a change of library.jsonc: if only names, groups, pins or labels change.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type {
	LibraryChoice,
	LibraryColor,
	LibraryComponent,
	LibraryNumber,
	LibraryOption,
	LibraryPreset,
} from "../../../src/scripts/ctikz/library.ts"
import { header } from "./codegen.ts"
import { ctikzVersion } from "./load.ts"
import { readManual } from "./manual.ts"

const root = join(import.meta.dirname, "../../..")

interface OptionRule extends LibraryOption {
	/** the components that get it. Without it: all whose drawing it changes */
	only?: string[]
	/** components that get it, too: it has an effect there that the app can't draw yet */
	also?: string[]
}
interface ChoiceRule {
	choice: string
	selectNone?: boolean
	only?: string[]
	/** components that get it, too: it has an effect there only together with other options */
	also?: string[]
	options: LibraryOption[]
}
interface NumberRule extends Omit<LibraryNumber, "default"> {
	only?: string[]
	/** components that get it, too: it has an effect there only together with other numbers */
	also?: string[]
}
interface Settings {
	groups: Record<string, string[]>
	names: Record<string, string>
	pins: Record<string, string[]>
	options: (OptionRule | ChoiceRule)[]
	numbers: NumberRule[]
	colors: LibraryColor[]
	add: { type: "node" | "path"; id: string; after: string; fillable: boolean }[]
	aliases: Record<string, string>
	presets: LibraryPreset[]
	skip: string[]
}

export interface Listed {
	type: "node" | "path"
	id: string
	name: string
	group: string
	fillable: boolean
	anchors: string[]
}

function readSettings(): Settings {
	const text = readFileSync(join(import.meta.dirname, "../library.jsonc"), "utf8")
	// comments (the file has no "//" inside strings) and trailing commas
	return JSON.parse(text.replace(/\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"))
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** The components, without what needs the generated drawing code */
export function listComponents(settings = readSettings()): Listed[] {
	const skip = new Set(settings.skip)
	const listed = new Map<string, Listed>()
	const groupOf = new Map(
		Object.entries(settings.groups).flatMap(([name, sections]) => sections.map((section) => [section, name]))
	)
	for (const entry of readManual()) {
		// Examples of a component with options. Some names are used twice and depend on the package options ("L"): the
		// longest name is the exact one.
		if (entry.names[0].includes(",")) continue
		const known = entry.names.find((name) => name in settings.names)
		const id = known ?? entry.names.reduce((a, b) => (b.length > a.length ? b : a))
		if (skip.has(id) || listed.has(id)) continue
		const group =
			groupOf.get(id) ?? groupOf.get(`${entry.section}/${entry.subsection}`) ?? groupOf.get(entry.section)
		if (!group)
			throw new Error(`${id}: library.jsonc has no group for the section "${entry.section}" of the manual`)
		const { type, fillable, anchors } = entry
		listed.set(id, { type, id, name: settings.names[id] ?? entry.description, group, fillable, anchors })
	}
	for (const { after, ...component } of settings.add) {
		const neighbor = listed.get(after)
		if (!neighbor) throw new Error(`library.jsonc: ${component.id} is after the unknown component ${after}`)
		listed.set(component.id, {
			...component,
			name: settings.names[component.id],
			group: neighbor.group,
			anchors: [],
		})
	}
	for (const id of [...Object.keys(settings.names), ...Object.values(settings.pins).flat()])
		if (!listed.has(id)) throw new Error(`library.jsonc: the manual has no component ${id}`)

	// the order of the groups, then nodes before paths, then the order of the manual
	const order = Object.keys(settings.groups)
	const rank = (c: Listed) => {
		const added = settings.add.find(({ id }) => id === c.id)
		return [
			order.indexOf(c.group),
			c.type === "node" ? 0 : 1,
			Array.from(listed.keys()).indexOf(added?.after ?? c.id),
			added ? 1 : 0,
		]
	}
	return Array.from(listed.values())
		.map((c) => ({ c, r: rank(c) }))
		.sort((a, b) => a.r.map((x, i) => x - b.r[i]).find((d) => d !== 0) ?? 0)
		.map(({ c }) => c)
}

/** The whole list. The generated drawing code has to exist: it tells which options and pins a component has. */
export async function buildLibrary(): Promise<LibraryComponent[]> {
	const { keysRead, prepareNode, preparePathSymbol } = await import("../../../src/scripts/ctikz/nodeDrawing.ts")
	const { pinsOf } = await import("../../../src/scripts/ctikz/library.ts")
	const { blockTextsOf } = await import("../../../src/scripts/ctikz/blockTexts.ts")
	const { OPTIONS } = await import("../../../src/generated/ctikz/options.ts")
	const settings = readSettings()
	const pinLists = new Map(
		Object.entries(settings.pins).flatMap(([pins, ids]) =>
			ids.map((id) => [id, pins.split(",").flatMap((pin) => pin.trim() || [])] as const)
		)
	)
	// only for comparisons, so the size of the texts doesn't matter
	const metrics = () => ({ w: 5, h: 5, d: 1 })

	const aliases = Object.entries(settings.aliases).flatMap(([names, words]) =>
		names.split(",").map((name) => ({ name, parts: wordsOf(name), words: wordsOf(words), isUsed: false }))
	)
	const aliasesOf = (name: string): string[] => {
		const own = wordsOf(name)
		const found = aliases.filter(({ parts }) => parts.every((part) => own.some((word) => word.startsWith(part))))
		found.forEach((alias) => (alias.isUsed = true))
		return [...new Set(found.flatMap(({ words }) => words))]
	}

	const library: LibraryComponent[] = []
	for (const { type, id, name, group, fillable, anchors } of listComponents(settings)) {
		const prepare = (options: string[], rotation: number, fill: string | null = null) =>
			type === "node" ?
				prepareNode(id, options, fill, { rotation, scaleX: 1, scaleY: 1 })
			:	preparePathSymbol(id, options, fill, {
					direction: rotation,
					mirror: false,
					invert: false,
					scale: 1,
					voltageConvention: "noold",
				})
		const draw = (options: string[], angle: number, fill: string | null) => {
			try {
				return JSON.stringify(prepare(options, angle, fill)!.draw(metrics))
			} catch {
				return null
			}
		}
		const oriented = prepare([], 0)?.oriented
		// also rotated: some options only change what stays upright
		const plain = (oriented ? [0, 90] : [0]).map((angle) => ({ angle, drawing: draw([], angle, null) }))
		if (plain.some(({ drawing }) => drawing === null))
			throw new Error(`${id} can't be drawn with the generated code`)
		const changes = (options: string[], fill: string | null = null) =>
			plain.some(({ angle, drawing }) => {
				const changed = draw(options, angle, fill)
				return changed !== null && changed !== drawing
			})
		const hasPin = (options: string[]) => (pin: string) => {
			try {
				prepare(options, 0)!.anchor(metrics, pin)
				return true
			} catch {
				return false
			}
		}

		/** The option as it is written for this component. An option of a node is searched in /tikz only. */
		const create = (option: LibraryOption): LibraryOption => {
			const key = option.name.split("=")[0]
			const prefix = type === "node" && !OPTIONS.handlers[`/tikz/${key}`] ? "circuitikz/" : ""
			const name = prefix + option.name
			const addPins = option.addPins?.filter(hasPin([name]))
			const subPins = option.subPins?.filter((pin) => pins.includes(pin))
			return {
				name,
				...(option.displayName ? { displayName: option.displayName } : {}),
				...(addPins?.length ? { addPins } : {}),
				...(subPins?.length ? { subPins } : {}),
			}
		}

		// The app always offers the ends of a path component, other anchors of it only if library.jsonc has them
		const pins = pinLists.get(id) ?? (type === "node" ? anchors : [])
		const options: LibraryOption[] = []
		const choices: LibraryChoice[] = []
		for (const rule of settings.options) {
			if (rule.only && !rule.only.includes(id)) continue
			if ("choice" in rule) {
				const all = rule.options.map(create)
				// one of them can be the default
				if (!rule.also?.includes(id) && !all.some((option) => changes([option.name]))) continue
				choices.push({ displayName: rule.choice, selectNone: rule.selectNone ?? true, options: all })
			} else {
				const option = create(rule)
				if (rule.also?.includes(id) || changes([option.name])) options.push(option)
				else if (rule.only) throw new Error(`${id}: the option ${option.name} has no effect`)
			}
		}

		const numbers: LibraryNumber[] = []
		for (const { only, also, ...rule } of settings.numbers) {
			if (only ? !only.includes(id) : numbers.some(({ key }) => key === rule.key)) continue
			// the first value of the panel can be CircuiTikZ's
			const written = [rule.min, rule.max].map((value) => `/tikz/circuitikz/${rule.key}=${value}`)
			if (also?.includes(id) || written.some((option) => changes([option])))
				numbers.push({ ...rule, default: Number(prepare([], 0)!.params[rule.key]) })
			else if (only) throw new Error(`${id}: the number ${rule.key} has no effect`)
		}

		const { shape } = prepare([], 0)!
		const read = keysRead(type, id, [])
		const texts = blockTextsOf(read)
		const colors = settings.colors.filter(({ key }) => read.includes(key))
		const otherNames = aliasesOf(name)
		const component: LibraryComponent = {
			type,
			id,
			name,
			...(otherNames.length ? { aliases: otherNames } : {}),
			group,
			fillable: fillable && changes([], "red"),
			pins,
			options,
			choices,
			...(numbers.length ? { numbers } : {}),
			...(colors.length ? { colors } : {}),
			...(shape === "flipflop" || shape === "muxdemux" ? { pinLabels: shape } : {}),
			...(texts.length ? { texts } : {}),
		}
		const missing = pinsOf(component, []).filter((pin) => !hasPin([])(pin))
		if (missing.length > 0) throw new Error(`${id} has no anchor ${missing.join(", ")}`)
		library.push(component)
	}
	const unused = aliases.find(({ isUsed }) => !isUsed)
	if (unused) throw new Error(`library.jsonc: no component has the name "${unused.name.trim()}" of the aliases`)
	return library
}

/** The buttons of the library for a component with options */
export function listPresets(): LibraryPreset[] {
	return readSettings().presets
}

export function libraryCode(library: LibraryComponent[]): string {
	const presets = listPresets()
	for (const { id, name } of presets)
		if (!library.some((component) => component.id === id)) throw new Error(`${name}: there is no component ${id}`)
	return [
		...header(ctikzVersion()),
		'import type { LibraryComponent, LibraryPreset } from "../../scripts/ctikz/library.ts"',
		"",
		"/** The components of the app in the order of the library, see tools/ctikz-transpile/library.jsonc */",
		"export const LIBRARY: LibraryComponent[] = [",
		// one component per line, for readable diffs
		...library.map((component) => `\t${JSON.stringify(component)},`),
		"]",
		"",
		"/** More buttons of the library: components with options */",
		"export const PRESETS: LibraryPreset[] = [",
		...presets.map((preset) => `\t${JSON.stringify(preset)},`),
		"]",
		"",
	].join("\n")
}

if (import.meta.main) {
	const library = await buildLibrary()
	writeFileSync(join(root, "src/generated/ctikz/library.ts"), libraryCode(library))
	console.log(`${library.length} components`)
}
