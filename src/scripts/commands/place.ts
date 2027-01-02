import { LIBRARY } from "../../generated/ctikz/library.ts"
import type { LibraryComponent, LibraryPreset } from "../ctikz/library.ts"
import type { AnyComponent } from "../model/kinds/components.ts"
import { nodeSymbolKind } from "../model/kinds/nodeSymbol.ts"
import { pathSymbolKind } from "../model/kinds/pathSymbol.ts"

const origin = { x: 0, y: 0 }

/** A new component of the library, to be placed */
export const createSymbol = (symbol: LibraryComponent, preset?: LibraryPreset): AnyComponent =>
	symbol.type === "node" ?
		nodeSymbolKind(symbol).create(preset?.options)
	:	pathSymbolKind(symbol).create([origin, origin])

/** @param id CircuiTikZ's name */
export function librarySymbol(type: LibraryComponent["type"], id: string): LibraryComponent {
	const symbol = LIBRARY.find((each) => each.type === type && each.id === id)
	if (!symbol) {
		throw new Error(`The library has no ${type} "${id}"`)
	}
	return symbol
}
