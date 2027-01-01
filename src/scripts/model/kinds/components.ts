// Reads and writes components of all kinds. The only place that knows which kind belongs to which save object.

import { LIBRARY } from "../../../generated/ctikz/library.ts"
import type { LibraryComponent } from "../../ctikz/library.ts"
import type { SavedFields } from "../feature.ts"
import { type Ellipse, ellipseKind } from "./ellipse.ts"
import { type Group, groupKind } from "./group.ts"
import { type NodeSymbol, nodeSymbolKind } from "./nodeSymbol.ts"
import { isPathLine, type PathLine, pathLineKinds } from "./pathLine.ts"
import { type PathSymbol, pathSymbolKind } from "./pathSymbol.ts"
import { type Polygon, polygonKind } from "./polygon.ts"
import { type Rectangle, rectangleKind } from "./rectangle.ts"
import { type Unknown, unknownKind } from "./unknown.ts"
import { type Wire, wireKind } from "./wire.ts"

export type AnyComponent =
	PathSymbol | PathLine | NodeSymbol | Wire | Rectangle | Ellipse | Polygon | Group<AnyComponent> | Unknown

const keyOf = (type: unknown, id: unknown) => `${type} ${id}`
const symbols = new Map(LIBRARY.map((symbol) => [keyOf(symbol.type, symbol.id), symbol as LibraryComponent]))

/** Null if this version doesn't know the component. Throws an error if it has a value that can't be used. */
function readKnown(saved: SavedFields): AnyComponent | null {
	const { type, id } = saved
	const symbol = symbols.get(keyOf(type, id))
	switch (type) {
		case "path":
			if (typeof id === "string" && isPathLine(id)) {
				return pathLineKinds[id].read(saved)
			}
			return symbol ? pathSymbolKind(symbol).read(saved) : null
		case "node":
			return symbol ? nodeSymbolKind(symbol).read(saved) : null
		case "wire":
			// with fewer points it isn't a wire
			return Array.isArray(saved.points) && saved.points.length >= 2 ? wireKind.read(saved) : null
		case "rect":
			return rectangleKind.read(saved)
		case "ellipse":
			return ellipseKind.read(saved)
		case "polygon":
			return polygonKind.read(saved)
		case "group":
			return groupKind.read(saved, readComponent)
		default:
			return null
	}
}

/** Never fails: a component that can't be read is kept as an unknown one */
export function readComponent(saved: SavedFields): AnyComponent {
	try {
		return readKnown(saved) ?? unknownKind.create(saved)
	} catch (error) {
		console.error(error)
		return unknownKind.create(saved, error instanceof Error ? error.message : String(error))
	}
}

export function writeComponent(component: AnyComponent): Record<string, unknown> {
	switch (component.kind) {
		case "path":
			return isLine(component) ?
					pathLineKinds[component.symbol].write(component)
				:	pathSymbolKind(symbolOf(component)).write(component)
		case "node":
			return nodeSymbolKind(symbolOf(component)).write(component)
		case "wire":
			return wireKind.write(component)
		case "rect":
			return rectangleKind.write(component)
		case "ellipse":
			return ellipseKind.write(component)
		case "polygon":
			return polygonKind.write(component)
		case "group":
			return groupKind.write(component, writeComponent)
		case "unknown":
			return unknownKind.write(component)
	}
}

/** Short and open are paths, too */
export const isLine = (component: PathSymbol | PathLine): component is PathLine => isPathLine(component.symbol)

const symbolOf = ({ kind, symbol }: PathSymbol | NodeSymbol) => symbols.get(keyOf(kind, symbol))!
