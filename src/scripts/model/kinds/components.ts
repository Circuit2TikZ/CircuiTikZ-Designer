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

/** The entry of the library for a component with a symbol */
export const symbolOf = ({ kind, symbol }: PathSymbol | NodeSymbol) => symbols.get(keyOf(kind, symbol))!

/** See `flipped` in moving.ts */
export const flipSymbol = (component: PathSymbol | NodeSymbol, horizontal: boolean) =>
	component.kind === "node" ?
		nodeSymbolKind(symbolOf(component)).flip(component, horizontal)
	:	pathSymbolKind(symbolOf(component)).flip(component, horizontal)

/** The name that the user sees */
export function titleOf(component: AnyComponent): string {
	switch (component.kind) {
		case "path":
			if (isLine(component)) return component.symbol === "short" ? "Short" : "Open"
			return symbolOf(component).name
		case "node":
			return symbolOf(component).name
		case "wire":
			return "Wire"
		case "rect":
			return "Rectangle"
		case "ellipse":
			return "Ellipse"
		case "polygon":
			return "Polygon"
		case "group":
			return "Group"
		case "unknown":
			return component.error ? "Component with an error" : "Unknown component"
	}
}

/** The name of its symbol in CircuiTikZ, e.g. "nmos". Null for shapes, wires and groups. */
export function symbolIdOf(component: AnyComponent): string | null {
	switch (component.kind) {
		case "path":
		case "node":
			return component.symbol
		case "unknown":
			return unknownKind.nameOf(component)
		default:
			return null
	}
}

/**
 * The component, or an unknown one if it can't be drawn: that one is saved as it was, and the others can still be used.
 * The same for the members of a group.
 *
 * @param draw throws an error if it can't be drawn
 */
export function drawable(
	component: AnyComponent,
	draw: (component: NodeSymbol | PathSymbol | PathLine) => unknown
): AnyComponent {
	if (component.kind === "group") {
		return { ...component, members: component.members.map((member) => drawable(member, draw)) }
	}
	try {
		// the others are only shapes, which can always be drawn
		if (component.kind === "node" || component.kind === "path") {
			draw(component)
		}
		return component
	} catch (error) {
		console.error(error)
		return unknownKind.create(writeComponent(component), error instanceof Error ? error.message : String(error))
	}
}
