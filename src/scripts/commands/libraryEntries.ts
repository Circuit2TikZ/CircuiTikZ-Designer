import { LIBRARY } from "../../generated/ctikz/library.ts"
import type { LibraryComponent } from "../ctikz/library.ts"
import type { AnyComponent } from "../model/kinds/components.ts"
import { ellipseKind } from "../model/kinds/ellipse.ts"
import { pathLineKinds } from "../model/kinds/pathLine.ts"
import { polygonKind } from "../model/kinds/polygon.ts"
import { rectangleKind } from "../model/kinds/rectangle.ts"
import { wireKind } from "../model/kinds/wire.ts"
import type { App } from "./app.ts"
import { createSymbol } from "./place.ts"

/** Something that the library offers */
export interface LibraryEntry {
	/** Never the same for two entries. The browser remembers it for the recently used ones. */
	readonly key: string
	readonly name: string
	readonly group: string
	/** Other words that the search finds */
	readonly aliases: readonly string[]
	/** What the thumbnail shows, missing for lines and shapes: they have an icon */
	readonly symbol?: LibraryComponent
	readonly icon?: string
	/** For a wire: whether all its segments are straight */
	readonly onlyStraight?: boolean
	/** @param option is switched on, one of the symbol */
	create(option?: string): AnyComponent
}

const SHAPES_GROUP = "Lines, shapes and text"
const origin = { x: 0, y: 0 }

const shape = (
	name: string,
	icon: string,
	aliases: string,
	create: () => AnyComponent,
	onlyStraight = false
): LibraryEntry => ({
	key: `shape:${name}`,
	name,
	group: SHAPES_GROUP,
	aliases: aliases.split(" ").filter(Boolean),
	icon,
	onlyStraight,
	create,
})

const shapes: LibraryEntry[] = [
	shape("Text", "title", "label", () => rectangleKind.create(true)),
	shape("Rectangle", "rectangle", "box square", () => rectangleKind.create(false)),
	shape("Ellipse", "circle", "circle", () => ellipseKind.create()),
	shape("Polygon", "pentagon", "", () => polygonKind.create()),
	shape("Wire", "polyline", "line", () => wireKind.create("none")),
	shape("Arrow", "turn_right", "wire line", () => wireKind.create("latex")),
	shape("Straight line", "horizontal_rule", "wire", () => wireKind.create("none"), true),
	shape("Straight arrow", "trending_flat", "line", () => wireKind.create("latex"), true),
	shape("Short", "remove", "wire", () => pathLineKinds.short.create([origin, origin])),
	shape("Open", "open_ends", "", () => pathLineKinds.open.create([origin, origin])),
]

const symbols = LIBRARY.filter(({ hidden }) => !hidden).map((symbol): LibraryEntry => ({
	key: `${symbol.type}:${symbol.id}`,
	name: symbol.name,
	group: symbol.group,
	aliases: symbol.aliases ?? [],
	symbol,
	create: (option) => createSymbol(symbol, option),
}))

/** In the order of the library */
export const libraryEntries: readonly LibraryEntry[] = [...shapes, ...symbols]

/** @param key e.g. "node:nmos" */
export function libraryEntry(key: string): LibraryEntry {
	const entry = libraryEntries.find((each) => each.key === key)
	if (!entry) {
		throw new Error(`The library has no entry "${key}"`)
	}
	return entry
}

/**
 * Places new components with the mouse, no matter if they are from the library or a shortcut
 *
 * @param option is switched on, one of the symbol
 */
export function placeEntry({ page, placeTool }: App, entry: LibraryEntry, option?: string) {
	page.showUsed(entry.key)
	placeTool.place(() => entry.create(option), entry.onlyStraight)
}
