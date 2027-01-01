import { type AnyComponent, isLine, writeComponent } from "../../model/kinds/components"
import { unknownKind } from "../../model/kinds/unknown"
import type { Canvas } from "../canvas"
import type { ComponentView } from "./componentView"
import { EllipseView } from "./ellipseView"
import { GroupView } from "./groupView"
import { NodeSymbolView } from "./nodeSymbolView"
import { PathLineView } from "./pathLineView"
import { PathSymbolView } from "./pathSymbolView"
import { PolygonView } from "./polygonView"
import { RectangleView } from "./rectangleView"
import { UnknownView } from "./unknownView"
import { WireView } from "./wireView"

/** Creates the view of a component, and the ones of its members that don't have one */
export function showComponent(canvas: Canvas, data: AnyComponent): ComponentView {
	let view: ComponentView
	try {
		view = createView(canvas, data)
		view.load(
			data.kind === "group" ?
				{ ...data, members: data.members.map((member) => showMember(canvas, member)) }
			:	data
		)
	} catch (error) {
		// Shown as an unknown one. Usually, `drawable` already finds the ones that can't be drawn.
		console.error(error)
		canvas.views.discard(data)
		try {
			view?.remove()
		} catch {
			// it is only half built
		}
		const message = error instanceof Error ? error.message : String(error)
		return showComponent(canvas, { ...unknownKind.create(writeComponent(data), message), id: data.id })
	}
	canvas.views.register(view)
	return view
}

const showMember = (canvas: Canvas, member: AnyComponent) =>
	(canvas.views.get(member.id) ?? showComponent(canvas, member)).data as AnyComponent

/** The view of a component that is not placed yet, or to be loaded */
export function createView(canvas: Canvas, data: AnyComponent): ComponentView {
	switch (data.kind) {
		case "path":
			return isLine(data) ? new PathLineView(canvas, data) : new PathSymbolView(canvas, data)
		case "node":
			return new NodeSymbolView(canvas, data)
		case "wire":
			return new WireView(canvas, data)
		case "rect":
			return new RectangleView(canvas, data)
		case "ellipse":
			return new EllipseView(canvas, data)
		case "polygon":
			return new PolygonView(canvas, data)
		case "group":
			return new GroupView(canvas, data)
		case "unknown":
			return new UnknownView(canvas, data)
	}
}
