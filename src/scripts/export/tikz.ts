import { ctikzsetOf } from "../model/globalDefaults.ts"
import { ellipseKind } from "../model/kinds/ellipse.ts"
import { groupKind } from "../model/kinds/group.ts"
import { type AnyComponent, isLine, symbolOf } from "../model/kinds/components.ts"
import { nodeSymbolKind } from "../model/kinds/nodeSymbol.ts"
import { pathLineKinds } from "../model/kinds/pathLine.ts"
import { pathSymbolKind } from "../model/kinds/pathSymbol.ts"
import { polygonKind } from "../model/kinds/polygon.ts"
import { rectangleKind } from "../model/kinds/rectangle.ts"
import { unknownKind } from "../model/kinds/unknown.ts"
import { wireKind } from "../model/kinds/wire.ts"
import type { Measure } from "../model/measure.ts"
import { nameCreator } from "../model/names.ts"
import { type Surroundings, surroundingsOf } from "../model/surroundings.ts"
import type { TikzContext } from "../model/tikz.ts"
import type { Circuit } from "../save/writeCircuit.ts"

const indented = (code: string) => "\t" + code.replaceAll("\n", "\n\t")

/** The CircuiTikZ code of a circuit */
export function exportTikz(circuit: Circuit, measure: Pick<Measure, "label">): string {
	const { fontSizeNote, libraries, defaults, components } = partsOf(circuit, measure)
	return [
		...fontSizeNote,
		...(libraries ? [libraries] : []),
		"\\begin{tikzpicture}[transform shape]",
		...(defaults ? [`\t${defaults}`] : []),
		"\t% Paths, nodes and wires:",
		...components.map(indented),
		"\\end{tikzpicture}",
	].join("\n")
}

/** The CircuiTikZ code of some components, for a picture that is already there */
export function exportTikzSnippet(circuit: Circuit, measure: Pick<Measure, "label">): string {
	const { fontSizeNote, libraries, defaults, components } = partsOf(circuit, measure)
	return [
		...fontSizeNote,
		// it has to be in front of the picture
		...(libraries ? [`% This code needs ${libraries}`] : []),
		// without the scope, they would change the rest of the picture, too
		...(defaults ?
			["\\begin{scope}", indented(defaults), ...components.map(indented), "\\end{scope}"]
		:	components),
	].join("\n")
}

function partsOf({ components, settings }: Circuit, measure: Pick<Measure, "label">) {
	const surroundings = surroundingsOf(settings, measure)
	const context: TikzContext = { createName: nameCreator(components) }
	const all = components as readonly AnyComponent[]
	const libraries = [...new Set(all.flatMap(librariesOf))]
	const defaults = ctikzsetOf(settings.defaults)
	const { baseFontSize } = settings
	return {
		// \tiny … \Huge depend on the font size of the document. So if this diagram wasn't designed for LaTeX's default,
		// note which size it needs.
		fontSizeNote:
			baseFontSize === 10 ?
				[]
			:	[
					`% This diagram was designed for a ${baseFontSize}pt base document font size.`,
					`% Text sizes (including \\tiny .. \\Huge below) will only match the design if this code is included in a document using \\documentclass[${baseFontSize}pt]{...} (or an equivalent \\normalsize).`,
				],
		libraries: libraries.length > 0 ? `\\usetikzlibrary{${libraries.join(", ")}}` : null,
		defaults: defaults.length > 0 ? `\\ctikzset{${defaults.join(", ")}}` : null,
		components: all.map((component) => tikzOf(component, surroundings, context)),
	}
}

function tikzOf(component: AnyComponent, surroundings: Surroundings, context: TikzContext): string {
	switch (component.kind) {
		case "path": {
			if (isLine(component)) {
				const kind = pathLineKinds[component.symbol]
				return kind.tikz(component, kind.layout(component, surroundings))
			}
			const kind = pathSymbolKind(symbolOf(component))
			return kind.tikz(component, kind.layout(component, surroundings))
		}
		case "node": {
			const kind = nodeSymbolKind(symbolOf(component))
			return kind.tikz(component, kind.layout(component), context)
		}
		case "wire":
			return wireKind.tikz(component)
		case "rect":
			return rectangleKind.tikz(component, rectangleKind.layout(component), context)
		case "ellipse":
			return ellipseKind.tikz(component, ellipseKind.layout(component), context)
		case "polygon":
			return polygonKind.tikz(component, polygonKind.layout(component))
		case "group":
			return groupKind.tikz(component.members.map((member) => tikzOf(member, surroundings, context)))
		case "unknown":
			return unknownKind.tikz(component)
	}
}

/** The TikZ libraries that its code needs */
function librariesOf(component: AnyComponent): string[] {
	switch (component.kind) {
		case "ellipse":
			return ellipseKind.tikzLibraries(component)
		case "group":
			return component.members.flatMap(librariesOf)
		default:
			return []
	}
}
