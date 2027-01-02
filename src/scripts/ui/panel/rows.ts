import type { Editor } from "../../editor/editor"
import type { Component, ComponentId } from "../../model/component"
import { type AnyComponent, isLine, symbolOf } from "../../model/kinds/components"
import { ellipseKind } from "../../model/kinds/ellipse"
import { nodeSymbolKind } from "../../model/kinds/nodeSymbol"
import { pathLineKinds } from "../../model/kinds/pathLine"
import { pathSymbolKind } from "../../model/kinds/pathSymbol"
import { polygonKind } from "../../model/kinds/polygon"
import { rectangleKind } from "../../model/kinds/rectangle"
import { unknownKind } from "../../model/kinds/unknown"
import { wireKind } from "../../model/kinds/wire"
import type { Category, Row } from "../../model/rows"
import { sub } from "../../model/values"

/** A row of the panel: the same one of each selected component */
export interface SharedRow {
	readonly type: Row<any>["type"]
	readonly category: Category
	/** In the order of the components */
	readonly rows: readonly Row<any>[]
}

/** The order of the parts in the panel. The buttons are in buttons.ts. */
const CATEGORIES: Category[] = [
	"manipulation",
	"ordering",
	"options",
	"fill",
	"stroke",
	"label",
	"voltage",
	"current",
	"text",
	"info",
]

/** All rows of one component, or the ones that all of several components have */
export function shareRows(components: readonly (readonly Row<any>[])[]): SharedRow[] {
	const [first, ...others] = components.map((rows) =>
		CATEGORIES.flatMap((category) => rows.filter((row) => row.category === category))
	)
	if (!first) return []
	if (others.length === 0) return first.map((row) => ({ type: row.type, category: row.category, rows: [row] }))
	const byKey = others.map((rows) => new Map(rows.map((row) => [keyOf(row), row])))
	return first
		.filter((row) => row.id !== "" && byKey.every((rows) => rows.has(keyOf(row))))
		.map((row) => ({
			type: row.type,
			category: row.category,
			rows: [row, ...byKey.map((rows) => rows.get(keyOf(row)))],
		}))
}

const keyOf = ({ category, id }: Row<any>) => `${category} ${id}`

/** Whether another component has the name */
function isTaken(name: string, except: ComponentId, components: readonly Component[]): boolean {
	return components.some(
		(component) =>
			(name !== "" && component.id !== except && (component as { name?: string }).name === name) ||
			(component.members !== undefined && isTaken(name, except, component.members))
	)
}

/** The rows of its kind. A change of one is a change of the fields of this component. */
export function rowsOf({ document, layouts }: Editor, component: AnyComponent): Row<any>[] {
	const isTakenByOther = (name: string) => isTaken(name, component.id, document.components)
	switch (component.kind) {
		case "path":
			return isLine(component) ?
					pathLineKinds[component.symbol].rows(component, layouts.of(component), isTakenByOther)
				:	pathSymbolKind(symbolOf(component)).rows(component, layouts.of(component), isTakenByOther)
		case "node":
			return nodeSymbolKind(symbolOf(component)).rows(component, layouts.of(component), isTakenByOther)
		case "wire":
			return wireKind.rows(component)
		case "rect":
			return rectangleKind.rows(component, isTakenByOther)
		case "ellipse":
			return ellipseKind.rows(component, isTakenByOther)
		case "polygon":
			return polygonKind.rows(component)
		case "unknown":
			return unknownKind.rows(component)
		case "group":
			return []
	}
}

/** What a move changes of the different geometries */
const PLACE_FIELDS = new Set(["position", "points", "start", "segments"])

/** Nothing in the panel depends on the place, but on the direction of a path: what "default" means can depend on it */
export function isOnlyMoved(before: AnyComponent, after: AnyComponent): boolean {
	const isSame = (field: string) => before[field as keyof AnyComponent] === after[field as keyof AnyComponent]
	if (!Object.keys(after).every((field) => isSame(field) || PLACE_FIELDS.has(field))) return false
	if (before.kind !== "path" || after.kind !== "path") return true
	const [a, b] = [before, after].map(({ points: [start, end] }) => sub(end, start))
	return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6
}
