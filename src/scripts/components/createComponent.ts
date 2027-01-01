import {
	type CircuitComponent,
	type ComponentSaveObject,
	EllipseComponent,
	GroupComponent,
	MainController,
	NodeSymbolComponent,
	PathLineComponent,
	PathSymbolComponent,
	PolygonComponent,
	RectangleComponent,
	UnknownComponent,
	WireComponent,
} from "../internal"
import type { SavedFields } from "../model/feature"
import { type AnyComponent, isLine, readComponent, writeComponent } from "../model/kinds/components"
import { unknownKind } from "../model/kinds/unknown"

/** Puts a component of a save file on the canvas. One that this version doesn't know is an {@link UnknownComponent}. */
export const createComponent = (saved: ComponentSaveObject): CircuitComponent =>
	show(readComponent(saved as unknown as SavedFields))

function show(data: AnyComponent): CircuitComponent {
	let component: CircuitComponent
	try {
		component = createFor(data)
		component.load(data)
		return component
	} catch (error) {
		// It can be read, but not drawn. It is kept, like an unknown one.
		console.error(error)
		if (component) {
			try {
				MainController.instance.removeComponent(component)
			} catch {
				// it is only half built
			}
		}
		const message = error instanceof Error ? error.message : String(error)
		return show(unknownKind.create(writeComponent(data), message))
	}
}

function createFor(data: AnyComponent): CircuitComponent {
	const symbolOf = (type: string, id: string) =>
		MainController.instance.symbols.find(({ component }) => component.type === type && component.id === id)
	switch (data.kind) {
		case "path":
			return isLine(data) ?
					new PathLineComponent(data.symbol)
				:	new PathSymbolComponent(symbolOf("path", data.symbol))
		case "node":
			return new NodeSymbolComponent(symbolOf("node", data.symbol))
		case "wire":
			return new WireComponent()
		case "rect":
			return new RectangleComponent()
		case "ellipse":
			return new EllipseComponent()
		case "polygon":
			return new PolygonComponent()
		case "group":
			return new GroupComponent(data.members.map(show))
		case "unknown":
			return new UnknownComponent(data)
	}
}
