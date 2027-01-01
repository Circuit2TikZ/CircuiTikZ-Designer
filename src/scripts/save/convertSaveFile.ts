import { mathOf } from "../ctikz/latexText.ts"
import { legacyOption, type OptionKey, type OptionValue } from "./legacyOptions.ts"
import { currentSaveVersion } from "./saveVersion.ts"

type Json = Record<string, any>

/**
 * Converts a save file of an older version to the current one. The parts that don't have the old form stay as they are,
 * so files without a version can be converted, too.
 */
export function convertSaveFile<T>(file: T): T {
	const { tikzSettings, baseFontSize, ...rest } = file as Json
	if (Number(rest.version) >= currentSaveVersion) {
		return moveSettingsToDefaults(file)
	}
	const settings = { ...(rest.settings ?? tikzSettings) }
	if (baseFontSize !== undefined) {
		settings.baseFontSize = Number(baseFontSize)
	}
	const components = rest.components ?? []
	return moveSettingsToDefaults({
		...rest,
		version: currentSaveVersion,
		settings,
		components: (Number(rest.version) === 2 ? components : convertComponents(components)).map(withTexts),
	} as T)
}

/** What has a text beside the component, and the field of the text */
const TEXT_FIELDS = { label: "value", voltage: "label", current: "label" }

/** Until version 2, labels, voltages and currents were formulas without the $ signs around them */
function withTexts<T>(component: T): T {
	const old = component as Json
	if (old?.type === "group" && Array.isArray(old.components)) {
		return { ...old, components: old.components.map(withTexts) } as T
	}
	if (typeof old !== "object" || old === null) {
		return component
	}
	const converted = { ...old }
	for (const [field, key] of Object.entries(TEXT_FIELDS)) {
		const formula = old[field]?.[key]
		const isText = typeof formula === "number" || (typeof formula === "string" && formula !== "")
		// some have the signs: files without a version, and where they were typed
		if (isText && mathOf(String(formula)) === null) {
			converted[field] = { ...old[field], [key]: `$${formula}$` }
		}
	}
	return converted as T
}

/** The settings which are global defaults since version 2, and their CircuiTikZ keys */
const SETTINGS_TO_DEFAULTS: Record<string, string> = {
	voltages: "voltage",
	voltageConvention: "voltage dir",
	labelOrientation: "label/align",
}

/**
 * Moves the settings that are global defaults now into `defaults`. Also in files of version 2 and later: the
 * builds of the development branch wrote them into `settings` before the release.
 */
function moveSettingsToDefaults<T>(file: T): T {
	const { settings, defaults, ...rest } = file as Json
	if (typeof settings !== "object" || settings === null) {
		return file
	}
	const moved = Object.keys(SETTINGS_TO_DEFAULTS).filter((key) => key in settings)
	if (moved.length == 0) {
		return file
	}
	const newSettings = { ...settings }
	const newDefaults = typeof defaults === "object" && defaults !== null ? { ...defaults } : {}
	for (const key of moved) {
		// a value in defaults is newer
		newDefaults[SETTINGS_TO_DEFAULTS[key]] ??= settings[key]
		delete newSettings[key]
	}
	return { ...rest, settings: newSettings, defaults: newDefaults } as T
}

/** Converts components of version 0.1, also the ones in groups. */
function convertComponents<T>(components: T[]): T[] {
	return components.map(convertComponent)
}

function convertComponent<T>(component: T): T {
	const old = component as Json
	switch (old?.type) {
		case "group":
			return { ...old, components: convertComponents(old.components ?? []) } as T
		case "node": {
			const { bodyDiodeSolid, ...node } = convertOptions(old)
			if (bodyDiodeSolid) {
				node.options = { ...node.options, "diode/full": true }
			}
			return node as T
		}
		case "path": {
			const path = convertOptions(old)
			if (typeof path.scale === "object" && path.scale !== null) {
				const { x, y } = path.scale
				path.scale = Math.abs(x)
				// the other fields are left out if they have their default value
				if (path.scale === 1) delete path.scale
				if (y < 0) path.mirror = true
				if (x < 0) path.invert = true
			}
			return path as T
		}
		case "rect":
			return (old.text ? { ...old, text: convertText(old.text) } : old) as T
		case "short":
		case "open":
			return { ...old, type: "path", id: old.type } as T
		default:
			return component
	}
}

/** The options were a list of names, see legacyOptions.ts */
function convertOptions(old: Json): Json {
	if (!Array.isArray(old.options)) {
		return { ...old }
	}
	const options: Record<string, OptionValue> = Object.fromEntries(
		old.options
			.map((name: string) => legacyOption(old.id, name))
			.filter((option: OptionKey | null): option is OptionKey => option !== null)
	)
	return { ...old, options }
}

/** The alignment of texts was the number of an enum */
function convertText(text: Json): Json {
	const align = ["left", "center", "right", "justify"][text.align]
	const justify = { [-1]: "start", 0: "center", 1: "end" }[text.justify as number]
	return { ...text, align: align ?? text.align, justify: justify ?? text.justify }
}
