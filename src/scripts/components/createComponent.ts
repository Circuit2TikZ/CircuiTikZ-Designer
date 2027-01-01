import {
	type CircuitComponent,
	type ComponentSaveObject,
	componentViews,
	currentEditor,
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

/** Adds a component of a save file to the circuit. One that this version doesn't know is an {@link UnknownComponent}. */
export function createComponent(saved: ComponentSaveObject): CircuitComponent {
	const view = showComponent(readComponent(saved as unknown as SavedFields))
	currentEditor.document.add(view.data)
	return view
}

/** Like {@link createComponent} for several ones */
export function createComponents(saved: ComponentSaveObject[]): CircuitComponent[] {
	let views: CircuitComponent[]
	currentEditor.document.batch(() => {
		views = saved.map(createComponent)
	})
	return views
}

/** Creates the view of a component, and the ones of its members that don't have one */
export function showComponent(data: AnyComponent): CircuitComponent {
	let view: CircuitComponent
	try {
		view = createFor(data)
		view.load(data.kind === "group" ? { ...data, members: data.members.map(showMember) } : data)
	} catch (error) {
		// It can be read, but not drawn. It is kept, like an unknown one.
		console.error(error)
		componentViews.discard(data)
		try {
			view?.remove()
		} catch {
			// it is only half built
		}
		const message = error instanceof Error ? error.message : String(error)
		return showComponent({ ...unknownKind.create(writeComponent(data), message), id: data.id })
	}
	componentViews.register(view)
	return view
}

const showMember = (member: AnyComponent) =>
	(componentViews.get(member.id) ?? showComponent(member)).data as AnyComponent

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
			return new GroupComponent()
		case "unknown":
			return new UnknownComponent(data)
	}
}
