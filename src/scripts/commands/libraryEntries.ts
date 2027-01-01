import { LIBRARY, PRESETS } from "../../generated/ctikz/library.ts"
import type { LibraryComponent, LibraryPreset } from "../ctikz/library.ts"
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
	readonly preset?: LibraryPreset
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
	shape("Open", "more_horiz", "", () => pathLineKinds.open.create([origin, origin])),
]

const symbols = LIBRARY.flatMap((symbol): LibraryEntry[] => {
	const shared = { group: symbol.group, aliases: symbol.aliases ?? [], symbol }
	return [
		{
			...shared,
			key: `${symbol.type}:${symbol.id}`,
			name: symbol.name,
			create: (option) => createSymbol(symbol, undefined, option),
		},
		...PRESETS.filter(({ id }) => id === symbol.id).map((preset) => ({
			...shared,
			key: `preset:${preset.name}`,
			name: preset.name,
			preset,
			create: () => createSymbol(symbol, preset),
		})),
	]
})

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
