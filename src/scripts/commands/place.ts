import type { LibraryComponent, LibraryPreset } from "../ctikz/library.ts"
import { type AnyComponent, readComponent } from "../model/kinds/components.ts"
import { nodeSymbolKind } from "../model/kinds/nodeSymbol.ts"
import { pathSymbolKind } from "../model/kinds/pathSymbol.ts"
import { parseOption } from "../save/legacyOptions.ts"

const origin = { x: 0, y: 0 }

/**
 * A new component of the library, to be placed
 *
 * @param option is switched on, as the library has it
 */
export function createSymbol(symbol: LibraryComponent, preset?: LibraryPreset, option?: string): AnyComponent {
	if (option === undefined) {
		return symbol.type === "node" ?
				nodeSymbolKind(symbol).create(preset?.options)
			:	pathSymbolKind(symbol).create([origin, origin])
	}
	const [key, value] = parseOption(option)
	return readComponent({
		type: symbol.type,
		id: symbol.id,
		...(symbol.type === "node" ? { position: origin } : { points: [origin, origin] }),
		options: { [key]: value },
	})
}
