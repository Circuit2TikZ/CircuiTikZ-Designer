import {
	type CircuitComponent,
	componentViews,
	EllipseComponent,
	GroupComponent,
	NodeSymbolComponent,
	PathLineComponent,
	PathSymbolComponent,
	PolygonComponent,
	RectangleComponent,
	UnknownComponent,
	WireComponent,
} from "../internal"
import { type AnyComponent, isLine, symbolOf, writeComponent } from "../model/kinds/components"
import { unknownKind } from "../model/kinds/unknown"

/** Creates the view of a component, and the ones of its members that don't have one */
export function showComponent(data: AnyComponent): CircuitComponent {
	let view: CircuitComponent
	try {
		view = createView(data)
		view.load(data.kind === "group" ? { ...data, members: data.members.map(showMember) } : data)
	} catch (error) {
		// Shown as an unknown one. Usually, `drawable` already finds the ones that can't be drawn.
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

/** The view of a component that is not placed yet, or to be loaded */
export function createView(data: AnyComponent): CircuitComponent {
	switch (data.kind) {
		case "path":
			return isLine(data) ? new PathLineComponent(data) : new PathSymbolComponent(symbolOf(data), data)
		case "node":
			return new NodeSymbolComponent(symbolOf(data), data)
		case "wire":
			return new WireComponent(data)
		case "rect":
			return new RectangleComponent(data)
		case "ellipse":
			return new EllipseComponent(data)
		case "polygon":
			return new PolygonComponent(data)
		case "group":
			return new GroupComponent()
		case "unknown":
			return new UnknownComponent(data)
	}
}
