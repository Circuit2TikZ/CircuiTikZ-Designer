/**
 * Stands in for src/scripts/internal.ts (see ts-resolver.mjs), which needs a browser: it has only what
 * the import uses. The component list comes from symbols.svg, like in the app.
 */
import { readFileSync } from "node:fs"

export { DiagnosticsCollector } from "../../src/scripts/import/diagnostics.ts"
export { parseTikz } from "../../src/scripts/import/tikzParser.ts"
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
export const arrowTips = []
export const basicDirections = []
export const fontSizes = []
export const strokeStyleChoices = []

const attribute = (tag, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1]
const number = (tag, name) => Number(attribute(tag, name) ?? 0)
const tags = (text, name) => Array.from(text.matchAll(new RegExp(`<${name} ([^>]*)/>`, "g")), (match) => match[1])
const option = (tag) => ({ name: attribute(tag, "name"), displayName: attribute(tag, "display") })
const key = (names) => [...names].sort().join(", ")

/**
 * The part of ComponentSymbol that the import uses. The app measures `viewBox` in the browser, here it is the one in
 * the file, so north, south west etc. can be slightly different.
 */
function readSymbol([, head, body]) {
	const optionsText = /<options>([\s\S]*?)<\/options>/.exec(body)?.[1] ?? ""
	const enums = Array.from(optionsText.matchAll(/<enumopt[^>]*>([\s\S]*?)<\/enumopt>/g), (match) => match[1])
	const variants = new Map()
	for (const [, variantHead, content = ""] of body.matchAll(/<variant ([^>]*?)(?:\/>|>([\s\S]*?)<\/variant>)/g)) {
		const [x, y, w, h] = attribute(variantHead, "viewBox")
			.split(/[\s,]+/)
			.map(Number)
		const variant = {
			mid: { x: number(variantHead, "x"), y: number(variantHead, "y") },
			viewBox: { x, y, w, h },
			pins: tags(content, "pin").map((pin) => ({
				name: attribute(pin, "name"),
				point: { x: number(pin, "x"), y: number(pin, "y") },
			})),
		}
		const names = tags(content, "option").map((tag) => attribute(tag, "name"))
		variants.set(key(names), variant)
		for (const derived of tags(content, "derived")) {
			variants.set(key([...names, attribute(derived, "option")]), variant)
		}
	}
	return {
		tikzName: attribute(head, "tikz"),
		isNodeSymbol: attribute(head, "type") === "node",
		fillable: attribute(head, "fillable") === "True",
		requiredTikzOptions: attribute(head, "requiredTikzOptions") ?? null,
		possibleOptions: tags(optionsText.replace(/<enumopt[\s\S]*?<\/enumopt>/g, ""), "option").map(option),
		possibleEnumOptions: enums.map((text) => ({ options: tags(text, "option").map(option) })),
		_mapping: variants,
		getVariant: (options) => variants.get(key(options.map((o) => o.name))),
	}
}

const symbolsFile = readFileSync(new URL("../../src/data/symbols.svg", import.meta.url), "utf8")
export const MainController = {
	instance: {
		symbols: Array.from(symbolsFile.matchAll(/<component ([^>]*)>([\s\S]*?)<\/component>/g), readSymbol),
	},
}
