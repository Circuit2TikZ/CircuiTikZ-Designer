import type { App } from "./app.ts"
import { keepLook } from "../ctikz/keepLook.ts"
import type { Editor } from "../editor/editor.ts"
import type { Layouts } from "../editor/layouts.ts"
import type { DiagnosticsCollector, ImportResult } from "../import/diagnostics.ts"
import type { ComponentId } from "../model/component.ts"
import type { SavedFields } from "../model/feature.ts"
import { DOCUMENT_FONT_SIZES } from "../model/fontSizes.ts"
import { readDefaults } from "../model/globalDefaults.ts"
import { type AnyComponent, drawable, isLine, readComponent, symbolOf } from "../model/kinds/components.ts"
import { nodeSymbolKind } from "../model/kinds/nodeSymbol.ts"
import { pathSymbolKind } from "../model/kinds/pathSymbol.ts"
import { unknownKind } from "../model/kinds/unknown.ts"
import { namesOf } from "../model/names.ts"
import { convertSaveFile } from "../save/convertSaveFile.ts"
import type { SavedComponent, SaveFile } from "../save/saveFile.ts"
import { makeNamesUnique } from "../save/uniqueNames.ts"
import type { CircuitDocument } from "../state/circuitDocument.ts"

/** Adds saved components in front of the others. Never fails: what can't be read or drawn becomes an unknown component. */
export function addSaved({ document, layouts }: Editor, saved: readonly SavedComponent[]): AnyComponent[] {
	const components = saved.map((each) =>
		drawable(readComponent(each as unknown as SavedFields), (component) => layouts.of(component))
	)
	document.batch(() => components.forEach((component) => document.add(component)))
	return components
}

/** Fills an empty editor, e.g. a new browser tab. The circuit is there from the beginning, so that is no undo step. */
export function loadCircuit(editor: Editor, file: SaveFile) {
	const { settings, defaults, components } = convertSaveFile(file)
	takeSettings(editor, settings, defaults)
	addSaved(editor, components)
	editor.history.commit()
}

/** Replaces the settings of the circuit. Before the components are added, they are drawn with them. */
function takeSettings({ document }: Editor, settings: unknown, defaults: unknown) {
	const baseFontSize = (settings as SaveFile["settings"] | undefined)?.baseFontSize
	document.updateSettings({
		baseFontSize: DOCUMENT_FONT_SIZES.find((size) => size === baseFontSize) ?? 10,
		defaults: readDefaults(defaults),
	})
	keepUnknownSettings(document, settings)
}

/** The ones that this version doesn't know, they are saved again */
function keepUnknownSettings(document: CircuitDocument, settings: unknown) {
	if (settings) {
		const { baseFontSize, ...unknown } = settings as Record<string, unknown>
		document.updateSettings({ unknown: structuredClone(unknown) })
	}
}

export function removeAll({ document }: Editor) {
	document.batch(() => document.components.forEach(({ id }) => document.remove(id)))
}

export interface ImportOptions {
	/** Whether to remove what is there */
	removeExisting: boolean
	/** Gets what the user should know about the components */
	collector: DiagnosticsCollector
	/** Whether the caller makes the undo step, when the components are at their place */
	isUnfinished?: boolean
}

/** Adds imported components and selects them: one undo step */
export function applyImportResult(
	app: App,
	result: ImportResult,
	{ removeExisting, collector, isUnfinished }: ImportOptions
): readonly ComponentId[] {
	const { editor } = app
	const { document, selection } = editor
	app.selectTool.cancel?.()
	if (removeExisting) {
		removeAll(editor)
	}

	// The base font size and the global defaults apply to the whole canvas, so they are only taken from a save file if
	// there is nothing else on it. Otherwise, and always for TikZ, the defaults of the source that differ are written into
	// the components, so they keep their look and the rest of the project doesn't change.
	let saved = result.components
	if (result.format === "json" && document.components.length === 0) {
		takeSettings(editor, result.settings, result.defaults)
	} else {
		const source = readDefaults(result.defaults)
		const kept = keepLook(saved, source, document.settings.defaults)
		saved = kept.components
		for (const key of kept.notKept) {
			const setting = source[key] === undefined ? `CircuiTikZ's ${key}` : `${key}=${source[key]}`
			collector.warning(`The components can't keep ${setting} of the source: it applies to the whole picture.`, {
				suggestion:
					"Set it in the Global defaults dialog (settings panel), if the whole picture should use it.",
				code: "defaults-not-kept",
			})
		}
		keepUnknownSettings(document, result.settings)
	}

	const unique = makeNamesUnique(saved, namesOf(document.components))
	if (unique.renamed.length > 0) {
		const names = unique.renamed.map(({ from, to }) => `${from} → ${to}`).join(", ")
		collector.warning(`Some names were already taken, so these components have a new one: ${names}.`, {
			code: "renamed",
			suggestion: "If your own TikZ code refers to one of them, use the new name there.",
		})
	}

	const components = addSaved(editor, unique.components)
	components.forEach((component, i) => report(component, i + 1, result.format === "json", editor.layouts, collector))
	const ids = components.map(({ id }) => id)
	selection.set(ids)
	if (!isUnfinished) editor.history.commit()
	return ids
}

const SHAPE_NAMES = { wire: "Wire", rect: "Rectangle", ellipse: "Ellipse", polygon: "Polygon" }

/**
 * Tells what of the component or the ones in its group this version can't show or change
 *
 * @param fromFile whether it is from a save file, which can come from another version of the app
 */
function report(
	component: AnyComponent,
	index: number,
	fromFile: boolean,
	layouts: Layouts,
	collector: DiagnosticsCollector
) {
	if (component.kind === "group") {
		component.members.forEach((member) => report(member, index, fromFile, layouts, collector))
		return
	}
	if (component.kind === "unknown") {
		const kept = "It is shown as a box with a question mark and stays in the file if you save it again. "
		const name = unknownKind.nameOf(component)
		if (component.error) {
			collector.warning(`Component #${index} ("${name}") couldn't be loaded.`, {
				code: "component-hydration",
				suggestion: kept + "Maybe it has a value that this version doesn't know. Error: " + component.error,
			})
		} else {
			collector.warning(`This version of the app doesn't know the component "${name}".`, {
				code: "component-unknown",
				suggestion: kept + "It is missing in the exported code.",
			})
		}
		return
	}
	if (!fromFile) return

	const name =
		component.kind === "node" ? component.symbol
		: component.kind !== "path" ? SHAPE_NAMES[component.kind]
		: component.symbol === "short" ? "Short"
		: component.symbol === "open" ? "Open"
		: component.symbol
	const fields = Object.keys(component.unknown)
	if (fields.length > 0) {
		collector.warning(
			`Component #${index} ("${name}") has fields that this version doesn't use: ${fields.join(", ")}.`,
			{
				code: "component-unknown-fields",
				suggestion: "They stay in the file if you save it again, but have no effect here.",
			}
		)
	}
	const other = otherOptions(component, layouts)
	if (other) {
		collector.warning(`Component #${index} ("${name}") has options that the panel doesn't offer: ${other.names}.`, {
			code: "component-other-options",
			suggestion:
				'You can remove them under "Imported options" in the properties. They are in the exported code. ' +
				(other.areDrawn ? "They are drawn, too." : "The drawing on the canvas is without them."),
		})
	}
}

/** The options of a symbol that the panel doesn't offer, null if there are none */
function otherOptions(component: AnyComponent, layouts: Layouts) {
	if (component.kind === "node") {
		const kind = nodeSymbolKind(symbolOf(component))
		const names = kind.describeOtherOptions(component)
		return names ? { names, areDrawn: layouts.of(component).otherDrawn } : null
	}
	if (component.kind === "path" && !isLine(component)) {
		const kind = pathSymbolKind(symbolOf(component))
		const names = kind.describeOtherOptions(component)
		return names ? { names, areDrawn: layouts.of(component).otherDrawn } : null
	}
	return null
}
