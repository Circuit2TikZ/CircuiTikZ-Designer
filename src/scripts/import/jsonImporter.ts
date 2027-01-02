import { convertSaveFile } from "../save/convertSaveFile.ts"
import { isNewerSaveVersion } from "../save/saveVersion.ts"
import { DiagnosticsCollector, type ImportResult } from "./diagnostics.ts"

/**
 * Parse a JSON save file into an {@link ImportResult} without applying it to the canvas.
 *
 * This stays a pure function - applying components to the scene is the job of
 * `applyImportResult`. Separating parse from apply means we can surface diagnostics before we
 * touch user state, and the caller can decide whether to proceed when there are errors.
 *
 * Diagnostic policy (to match the "don't just fail" requirement):
 *   • JSON syntax errors produce a single diagnostic with line/column extracted from the error
 *     message; we return a result with zero components so the user can retry.
 *   • Schema anomalies (missing fields, wrong types) produce warnings but we still hand back
 *     whatever components we could rescue.
 *   • Files that are too old or come from a newer app are refused, with a message that says what to do.
 */
export function importFromJSON(sourceText: string): ImportResult {
	const collector = new DiagnosticsCollector(sourceText)

	// --------------------- JSON.parse with location recovery -------------- //
	let parsed: unknown
	try {
		parsed = JSON.parse(sourceText)
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err)
		const loc = jsonErrorLocation(msg, sourceText)
		collector.error("The file isn't valid JSON.", {
			line: loc.line,
			column: loc.column,
			suggestion:
				"Common causes: a trailing comma, an unmatched brace or bracket, or an unescaped quote. " +
				"Opening the file in a JSON validator (or pasting it into the browser's console as JSON.parse) " +
				"will point at the exact character.",
			code: "json-syntax",
		})
		// Retain the raw parser message as an info note for completeness.
		collector.info("Raw parser message: " + msg, { code: "json-syntax-raw" })
		return {
			format: "json",
			success: false,
			components: [],
			diagnostics: collector.all(),
			sourceText,
		}
	}

	// --------------------- Schema validation ------------------------------ //
	// Before v0.7 the root was a plain array of components. These files are not supported since v0.9.
	if (Array.isArray(parsed)) {
		collector.error("This file was saved with version 0.6 or older, which is not supported anymore.", {
			code: "legacy-format",
			suggestion: "Open it in version 0.8.2 of the app and save it again. The new file can be imported here.",
		})
		return {
			format: "json",
			success: false,
			components: [],
			diagnostics: collector.all(),
			sourceText,
		}
	}

	if (parsed === null || typeof parsed !== "object") {
		collector.error(
			"The JSON was valid but didn't contain a save file - expected an object with a 'components' array.",
			{ code: "schema-root", suggestion: "Make sure the file is a save exported from this app." }
		)
		return {
			format: "json",
			success: false,
			components: [],
			diagnostics: collector.all(),
			sourceText,
		}
	}

	const root = parsed as Record<string, unknown>

	if (isNewerSaveVersion(root.version)) {
		collector.error("This file was saved with a newer version of the app, so this version can't read it.", {
			code: "newer-version",
			suggestion: "Reload the page or update the app, then import the file again.",
		})
		return {
			format: "json",
			success: false,
			components: [],
			diagnostics: collector.all(),
			sourceText,
		}
	}
	if (root.version === undefined) {
		collector.warning("This save file has no 'version' field. It is read like a file of the current version.", {
			code: "schema-version",
		})
	}

	// Components: required array.
	if (!Array.isArray(root.components)) {
		collector.error(
			"The save file is missing its 'components' list (or it isn't an array). There's nothing to import.",
			{ code: "schema-components", suggestion: "Check that the file was written by this app's Save button." }
		)
		return {
			format: "json",
			success: false,
			components: [],
			diagnostics: collector.all(),
			sourceText,
		}
	}

	const file = convertSaveFile({ ...root, components: normalizeComponentsArray(root.components, collector) }) as {
		components: any[]
		settings?: { baseFontSize?: number }
		defaults?: unknown
	}

	// settings and defaults: optional; if present must be objects.
	const isObject = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value)
	let settings = file.settings
	if (settings !== undefined && !isObject(settings)) {
		settings = undefined
		collector.warning(
			"The settings in the file weren't an object - skipping them and keeping your current settings.",
			{ code: "schema-settings" }
		)
	}
	let defaults = file.defaults
	if (defaults !== undefined && !isObject(defaults)) {
		defaults = undefined
		collector.warning(
			"The global defaults in the file weren't an object - skipping them and keeping your current ones.",
			{ code: "schema-defaults" }
		)
	}

	return {
		format: "json",
		success: true,
		components: file.components,
		settings,
		defaults,
		baseFontSize: settings?.baseFontSize,
		diagnostics: collector.all(),
		sourceText,
	}
}

/**
 * Sanity-check each entry in a components array, dropping obvious garbage with a warning. We
 * don't try to hydrate here - that's `applyImportResult`'s job - but we do make sure each entry
 * at least has a `type` string so the downstream factory lookup has something to work with.
 */
function normalizeComponentsArray(raw: unknown[], collector: DiagnosticsCollector): any[] {
	const out: any[] = []
	for (let i = 0; i < raw.length; i++) {
		const entry = raw[i]
		if (entry === null || typeof entry !== "object") {
			collector.warning(`Component #${i + 1} in the save file wasn't an object - skipped.`, {
				code: "schema-component-shape",
			})
			continue
		}
		const type = (entry as Record<string, unknown>).type
		if (typeof type !== "string" || type.length === 0) {
			collector.warning(`Component #${i + 1} has no 'type' field - skipped.`, {
				code: "schema-component-type",
				suggestion: "Every component needs a 'type' (e.g. 'wire', 'node', 'rect'). This one will be ignored.",
			})
			continue
		}
		out.push(entry)
	}
	return out
}

/**
 * Best-effort extraction of line/column from a JSON.parse error message. Different engines write
 * the location differently; we try the two common forms.
 */
function jsonErrorLocation(msg: string, source: string): { line?: number; column?: number } {
	// V8: "Unexpected token } in JSON at position 123"
	const posMatch = msg.match(/position\s+(\d+)/)
	if (posMatch) {
		const pos = Math.max(0, parseInt(posMatch[1], 10))
		const clipped = source.slice(0, pos)
		const line = clipped.split(/\r?\n/).length
		const lastNL = clipped.lastIndexOf("\n")
		const column = lastNL === -1 ? pos + 1 : pos - lastNL
		return { line, column }
	}
	// SpiderMonkey/others: "line 3 column 5"
	const lcMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i)
	if (lcMatch) {
		return { line: parseInt(lcMatch[1], 10), column: parseInt(lcMatch[2], 10) }
	}
	return {}
}
