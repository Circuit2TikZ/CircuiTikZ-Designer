import { DiagnosticsCollector, type ImportResult } from "../../import/diagnostics"
import { importFromJSON } from "../../import/jsonImporter"
import { transformTikz } from "../../import/tikzTransformer"
import type { App } from "../../commands/app"
import { applyImportResult } from "../../commands/load"

export type ImportFormat = ImportResult["format"]

/** Null if the name doesn't tell it, e.g. for a text file */
export function formatOfFile(name: string): ImportFormat | null {
	if (/\.json$/i.test(name)) return "json"
	if (/\.(tex|tikz|pgf)$/i.test(name)) return "tikz"
	return null
}

/** Null if it is neither. A few lines of a picture are enough. */
export function detectFormat(text: string): ImportFormat | null {
	const trimmed = text.trim()
	if (/^[{[]/.test(trimmed)) {
		try {
			JSON.parse(trimmed)
			return "json"
		} catch {
			// TikZ can begin with a bracket, too
		}
	}
	const isTikz =
		/\\begin\s*\{\s*(circuitikz|tikzpicture)\s*\}/i.test(trimmed) ||
		/\\(draw|node|ctikzset|usetikzlibrary|path)\b/.test(trimmed)
	return isTikz ? "tikz" : null
}

/**
 * Adds the components of a text to the circuit and shows them. Never fails.
 *
 * @param options.isPasted whether the mouse carries them, instead of showing them where the text says
 * @returns with everything that the user should know
 */
export function importText(
	app: App,
	text: string,
	format: ImportFormat,
	{ removeExisting = false, isPasted = false }: { removeExisting?: boolean; isPasted?: boolean }
): ImportResult {
	const result = format === "json" ? importFromJSON(text) : readTikz(text)
	if (result.components.length === 0) return result

	const collector = new DiagnosticsCollector(text)
	result.diagnostics.forEach((diagnostic) => collector.add(diagnostic))
	if (isPasted) {
		app.carryTool.carry(() =>
			applyImportResult(app, result, { removeExisting: false, collector, isUnfinished: true })
		)
		return { ...result, diagnostics: collector.all() }
	}
	applyImportResult(app, result, { removeExisting, collector })
	try {
		// the coordinates often are far from the origin
		app.canvas.fitView()
	} catch (error) {
		collector.info("Couldn't auto-fit the view - the import itself succeeded.", {
			code: "fit-view-skipped",
			suggestion: `Raw error: ${messageOf(error)}`,
		})
	}
	return { ...result, diagnostics: collector.all() }
}

function readTikz(text: string): ImportResult {
	try {
		return transformTikz(text)
	} catch (error) {
		// it reports what it doesn't understand and shouldn't throw
		const collector = new DiagnosticsCollector(text)
		collector.error("Something went wrong while parsing your CircuiTikZ code.", {
			code: "tikz-unexpected",
			suggestion:
				"This is almost always a bug in the importer rather than in your file - please keep a copy of the source. " +
				`Raw message: ${messageOf(error)}`,
		})
		return { format: "tikz", success: false, components: [], diagnostics: collector.all(), sourceText: text }
	}
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
