import { flipInPlace, rotateInPlace } from "../../commands/arrange"
import type { App } from "../../commands/app"
import { ungroup } from "../../commands/group"
import { bringToFront, moveOneStep, sendToBack } from "../../commands/order"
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
import type { Row } from "../../model/rows"
import { sub } from "../../model/values"
import { ButtonGridProperty } from "./inputs/buttonGridProperty"
import { SectionHeaderProperty } from "./inputs/sectionHeaderProperty"
import { ModelRows } from "./modelRows"
import { PropertiesCollection, PropertyCategories } from "./propertiesCollection"

/** Whether another component has the name */
function isTaken(name: string, except: ComponentId, components: readonly Component[]): boolean {
	return components.some(
		(component) =>
			(name !== "" && component.id !== except && (component as { name?: string }).name === name) ||
			(component.members !== undefined && isTaken(name, except, component.members))
	)
}

/** The rows of its kind. A change of one is a change of the fields of this component. */
function rowsOf({ document, layouts }: Editor, component: AnyComponent): Row<any>[] {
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
function isOnlyMoved(before: AnyComponent, after: AnyComponent): boolean {
	const isSame = (field: string) => before[field as keyof AnyComponent] === after[field as keyof AnyComponent]
	if (!Object.keys(after).every((field) => isSame(field) || PLACE_FIELDS.has(field))) return false
	if (before.kind !== "path" || after.kind !== "path") return true
	const [a, b] = [before, after].map(({ points: [start, end] }) => sub(end, start))
	return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6
}

/** What the panel shows of one component. It is slow to build, so it is kept until the component is removed. */
export class ComponentProperties {
	public readonly properties = new PropertiesCollection()
	private readonly rows: ModelRows<any>

	constructor(
		private readonly app: App,
		private component: AnyComponent
	) {
		const { editor, toolbox, selectTool } = app
		const { id } = component
		this.addPositioning(id)
		this.addOrdering(id)
		if (component.kind === "group") this.addGrouping(id)
		this.rows = new ModelRows(
			rowsOf(editor, component),
			this.properties,
			(values) => {
				toolbox.switchTo(selectTool)
				editor.document.update(id, values)
			},
			() => editor.history.commit()
		)
	}

	/** @param isSure whether something changed in any case, e.g. a global default */
	public show(component: AnyComponent, isSure: boolean) {
		const isMove = !isSure && isOnlyMoved(this.component, component)
		this.component = component
		if (!isMove) this.rows.show(rowsOf(this.app.editor, component))
	}

	private addPositioning(id: ComponentId) {
		const { editor } = this.app
		const rotate = (degrees: number) => editor.step(() => rotateInPlace(editor, [id], degrees))
		const flip = (horizontal: boolean) => editor.step(() => flipInPlace(editor, [id], horizontal))
		const positioning = new ButtonGridProperty(
			2,
			[
				["Rotate 90° CW", "rotate_right"],
				["Rotate 90° CCW", "rotate_left"],
				["Rotate 45° CW", "rotate_right"],
				["Rotate 45° CCW ", "rotate_left"],
				["Flip vertically", ["flip", "rotateText"]],
				["Flip horizontally", "flip"],
			],
			[
				() => rotate(-90),
				() => rotate(90),
				() => rotate(-45),
				() => rotate(45),
				() => flip(true),
				() => flip(false),
			],
			false,
			[
				"Rotate the component 90 degrees clockwise",
				"Rotate the component 90 degrees counter clockwise",
				"Rotate the component 45 degrees clockwise",
				"Rotate the component 45 degrees counter clockwise",
				"Flip the component around its x-axis",
				"Flip the component around its y-axis",
			]
		)
		this.properties.add(PropertyCategories.manipulation, positioning)
	}

	private addOrdering(id: ComponentId) {
		const { editor } = this.app
		const { document } = editor
		const ordering = new ButtonGridProperty(
			2,
			[
				["Foreground", ""],
				["Background", ""],
				["Forward", ""],
				["Backward", ""],
			],
			[
				() => editor.step(() => bringToFront(document, [id])),
				() => editor.step(() => sendToBack(document, [id])),
				() => editor.step(() => moveOneStep(document, [id], 1)),
				() => editor.step(() => moveOneStep(document, [id], -1)),
			],
			false,
			[
				"Bring the component to the foreground",
				"Move the component to the background",
				"Move the component one step towards the foreground",
				"Move the component one step towards the background",
			]
		)
		this.properties.add(PropertyCategories.ordering, new SectionHeaderProperty("Ordering"))
		this.properties.add(PropertyCategories.ordering, ordering)
	}

	private addGrouping(id: ComponentId) {
		const { editor } = this.app
		const grouping = new ButtonGridProperty(
			1,
			[["Ungroup", ""]],
			[() => editor.step(() => ungroup(editor, id))],
			undefined,
			undefined,
			"ordering:ungroup"
		)
		this.properties.add(PropertyCategories.ordering, new SectionHeaderProperty("Grouping"))
		this.properties.add(PropertyCategories.ordering, grouping)
	}
}
