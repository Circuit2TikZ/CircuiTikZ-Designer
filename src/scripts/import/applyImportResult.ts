import {
	CanvasController,
	CircuitComponent,
	DiagnosticsCollector,
	EnvironmentVariableController,
	GroupComponent,
	GlobalDefaults,
	ImportResult,
	SavedSettings,
	MainController,
	namesInUse,
	SelectionController,
	SelectionMode,
	UnknownComponent,
	Undo,
	createComponent,
} from "../internal"
import { keepLook } from "../ctikz/keepLook"
import { makeNamesUnique } from "../utils/uniqueNames"

export interface ApplyOptions {
	/** Clear the existing scene before applying the import (the "Remove existing components" checkbox). */
	removeExisting: boolean
	/** Select the newly imported components on the canvas so the user can see what landed. */
	selectImported: boolean
	/** The collector to extend with per-component hydration diagnostics. Caller owns it. */
	collector: DiagnosticsCollector
	/** Zoom / pan the canvas so the imported components land in view. Defaults to true. */
	fitViewAfter?: boolean
}

/**
 * Apply an {@link ImportResult} to the canvas.
 *
 * Runs inside a single Undo boundary (one `Undo.addState` at the end) so the whole import is
 * revertible with one Ctrl+Z. Each individual component hydration is wrapped in try/catch - one
 * bad component can never abort the others, and every failure ends up as a diagnostic in the
 * caller's collector.
 *
 * Returns the hydrated components (for Stage 8's auto-select + fit-view work, currently handled
 * inline here).
 */
export function applyImportResult(result: ImportResult, opts: ApplyOptions): CircuitComponent[] {
	// --------------------- Clear existing scene if requested ----------------
	if (opts.removeExisting) {
		SelectionController.instance.selectAll()
		SelectionController.instance.removeSelection()
	}

	// The base font size and the global defaults apply to the whole canvas, so they are only taken from a save file if
	// there is nothing else on it. Before the components are created, they use them. A save file without them has
	// the 10pt default and CircuiTikZ's defaults. Otherwise, and always for TikZ, the defaults of the source that
	// differ are written into the components, so they keep their look and the rest of the project doesn't change.
	let components = result.components
	if (result.format == "json" && MainController.instance.placedComponents.length == 0) {
		EnvironmentVariableController.instance.setBaseFontSizeFromJson(result.baseFontSize)
		GlobalDefaults.instance.fromJson(result.defaults)
		EnvironmentVariableController.instance.showDefaults()
	} else {
		const source = isObject(result.defaults) ? result.defaults : {}
		const kept = keepLook(components, source, GlobalDefaults.instance.toJson())
		components = kept.components
		for (const key of kept.notKept) {
			const value = source[key]
			const setting = value === undefined ? `CircuiTikZ's ${key}` : `${key}=${value}`
			opts.collector.warning(
				`The components can't keep ${setting} of the source: it applies to the whole picture.`,
				{
					suggestion:
						"Set it in the Global defaults dialog (settings panel), if the whole picture should use it.",
					code: "defaults-not-kept",
				}
			)
		}
	}
	if (result.settings) {
		EnvironmentVariableController.instance.fromJson(result.settings as SavedSettings)
	}

	const unique = makeNamesUnique(components, namesInUse())
	components = unique.components
	if (unique.renamed.length > 0) {
		const names = unique.renamed.map(({ from, to }) => `${from} → ${to}`).join(", ")
		opts.collector.warning(`Some names were already taken, so these components have a new one: ${names}.`, {
			code: "renamed",
			suggestion: "If your own TikZ code refers to one of them, use the new name there.",
		})
	}

	// --------------------- Per-component hydration ------------------------- //
	const hydrated: CircuitComponent[] = []
	for (let i = 0; i < components.length; i++) {
		const saveObj = components[i]
		const declaredType = (saveObj as { type?: string })?.type ?? "unknown"
		try {
			const c = createComponent(saveObj)
			hydrated.push(c)
			reportComponent(c, i + 1, result.format == "json", opts.collector)
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err)
			opts.collector.error(`Component #${i + 1} (type "${declaredType}") couldn't be loaded.`, {
				suggestion: "Raw error: " + msg,
				code: "component-hydration",
			})
		}
	}

	// --------------------- Post-apply bookkeeping -------------------------- //
	if (opts.selectImported && hydrated.length > 0) {
		SelectionController.instance.deactivateSelection()
		SelectionController.instance.activateSelection()
		SelectionController.instance.selectComponents(hydrated, SelectionMode.RESET)
	}

	// Fit view. We skip this when the user asked us not to, or when the import is a partial /
	// additive save-file load where the user might prefer their current camera. For TikZ imports,
	// coordinates often land far from the canvas origin, so fitting the view is almost always
	// the right default.
	const shouldFit = opts.fitViewAfter ?? true
	if (shouldFit && hydrated.length > 0) {
		try {
			CanvasController.instance.fitView()
		} catch (err) {
			// fitView depends on SVG bboxes being populated, which requires the components to be
			// rendered. If we're running during a reset race, swallow the error - the user still
			// has the imported circuit, just with the camera unchanged.
			const msg = err instanceof Error ? err.message : String(err)
			opts.collector.info("Couldn't auto-fit the view - the import itself succeeded.", {
				code: "fit-view-skipped",
				suggestion: "Raw error: " + msg,
			})
		}
	}

	Undo.addState()

	return hydrated
}

/**
 * Tells what of the component or the ones in its group this version can't show or change
 *
 * @param fromFile whether it is from a save file, which can come from another version of the app
 */
function reportComponent(
	component: CircuitComponent,
	index: number,
	fromFile: boolean,
	collector: DiagnosticsCollector
) {
	if (component instanceof GroupComponent) {
		for (const grouped of component.groupedComponents) {
			reportComponent(grouped, index, fromFile, collector)
		}
	} else if (component instanceof UnknownComponent) {
		const kept = "It is shown as a box with a question mark and stays in the file if you save it again. "
		if (component.error) {
			collector.warning(`Component #${index} ("${component.unknownName}") couldn't be loaded.`, {
				code: "component-hydration",
				suggestion: kept + "Maybe it has a value that this version doesn't know. Error: " + component.error,
			})
		} else {
			collector.warning(`This version of the app doesn't know the component "${component.unknownName}".`, {
				code: "component-unknown",
				suggestion: kept + "It is missing in the exported code.",
			})
		}
	} else if (fromFile) {
		const name =
			(component as { referenceSymbol?: { tikzName: string } }).referenceSymbol?.tikzName ?? component.displayName
		const fields = Object.keys(component.unknownFields)
		if (fields.length > 0) {
			collector.warning(
				`Component #${index} ("${name}") has fields that this version doesn't use: ${fields.join(", ")}.`,
				{
					code: "component-unknown-fields",
					suggestion: "They stay in the file if you save it again, but have no effect here.",
				}
			)
		}
		const symbol = component as unknown as { otherOptions?: string; otherOptionsDrawn?: boolean }
		if (symbol.otherOptions) {
			collector.warning(
				`Component #${index} ("${name}") has options that the panel doesn't offer: ${symbol.otherOptions}.`,
				{
					code: "component-other-options",
					suggestion:
						'You can remove them under "Imported options" in the properties. They are in the exported code. ' +
						(symbol.otherOptionsDrawn ? "They are drawn, too." : (
							"The drawing on the canvas is without them."
						)),
				}
			)
		}
	}
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
}
