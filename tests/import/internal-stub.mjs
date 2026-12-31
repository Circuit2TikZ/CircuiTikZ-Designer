/**
 * Stands in for src/scripts/internal.ts (see ts-resolver.mjs), which needs a browser: it has only what
 * the import uses. The component list is the one of the app.
 */
import { LIBRARY } from "../../src/generated/ctikz/library.ts"
import { numberOf, pinsOf } from "../../src/scripts/ctikz/library.ts"

export { DiagnosticsCollector } from "../../src/scripts/import/diagnostics.ts"
export { parseTikz } from "../../src/scripts/import/tikzParser.ts"
export { convertSaveFile } from "../../src/scripts/save/convertSaveFile.ts"
export { parseOption } from "../../src/scripts/save/legacyOptions.ts"
export { isNewerSaveVersion } from "../../src/scripts/save/saveVersion.ts"

// Types. Node doesn't know that and needs an export for each import without "type".
export const ComponentSymbol = undefined
export const CtikzsetStatement = undefined
export const DrawStatement = undefined
export const ImportResult = undefined
export const NodeStatement = undefined
export const TikzCoordinate = undefined
export const TikzDocument = undefined
export const TikzOption = undefined
export const TikzOptionList = undefined
export const TikzPathConnector = undefined
export const TikzPathElement = undefined
export const TikzPathEmbeddedNode = undefined
export const TikzStatement = undefined

// Only for styles of wires and texts, which the checks with this stub don't look at.
// only what the importer reads, the app has more
export const arrowTips = [
	{ key: "latex", tikz: "latex" },
	{ key: "to", tikz: "to" },
]
export const basicDirections = []
export const fontSizes = []
export const strokeStyleChoices = []

/** The part of ComponentSymbol that the import uses */
const createSymbol = (component) => ({
	tikzName: component.id,
	isNodeSymbol: component.type === "node",
	pinLabels: component.pinLabels,
	possibleTexts: component.texts ?? [],
	fillable: component.fillable,
	possibleOptions: component.options,
	possibleEnumOptions: component.choices,
	possibleNumbers: component.numbers ?? [],
	numberOf: (key, params) => numberOf(component, key, params),
	pinNames: (options, params) =>
		pinsOf(
			component,
			options.map((option) => option.name),
			params
		),
})

export const MainController = {
	instance: { symbols: LIBRARY.map(createSymbol) },
}
