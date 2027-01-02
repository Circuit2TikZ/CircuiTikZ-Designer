import type * as SVG from "@svgdotjs/svg.js"
import type { PlacingTool } from "../../commands/app"
import type { Canvas } from "../canvas"
import type { ComponentView } from "../views/componentView"
import { createView } from "../views/createView"
import { WireView } from "../views/wireView"
import type { Tool, Toolbox } from "../../editor/toolbox"
import type { Component } from "../../model/component"
import type { AnyComponent } from "../../model/kinds/components"
import type { NodeSymbol } from "../../model/kinds/nodeSymbol"

/** Places a new component. It belongs to the tool until it is finished, so it isn't saved or exported. */
export class PlaceTool implements PlacingTool {
	public readonly name = "place"
	private view: ComponentView | null = null
	/** Creates the next one */
	private create: () => AnyComponent
	private onlyStraight = false
	/** Will be selected at the end */
	private lastPlaced: ComponentView | null = null

	constructor(
		private readonly canvas: Canvas,
		private readonly tools: Toolbox,
		private readonly afterwards: Tool
	) {
		canvas.editor.history.subscribe((event) => {
			// it snaps to the components that are there now
			if (event !== "step" && this.view) canvas.snapping.updateSnapPoints(this.view, false)
		})
	}

	public get component(): Component | null {
		return this.view?.data ?? null
	}

	/** Ends what is going on, also a drag, before the component is created */
	public place(create: () => AnyComponent, onlyStraight = false) {
		if (this.tools.active === this) {
			this.stop(this)
		} else {
			this.tools.switchTo(this)
		}
		this.create = create
		this.onlyStraight = onlyStraight
		this.begin(create())
		this.tools.notify()
	}

	private begin(data: AnyComponent) {
		const component = createView(this.canvas, data)
		if (component instanceof WireView) component.onlyStraight = this.onlyStraight
		this.view = component
		this.canvas.snapping.updateSnapPoints(component, false)
		this.canvas.snapping.showSnapPoints()
		this.canvas.cursor.visible = component.isPlacedByPoints

		// at once at the mouse
		const position = this.canvas.lastPoint
		component.placeMove(position)
		this.canvas.cursor.moveTo(this.canvas.snapping.snapPoint(position, component))
		this.canvas.snapping.recalculateAdditionalSnapPoints()
	}

	public stop(next: Tool) {
		const component = this.view
		if (component) {
			component.placeFinish()
			this.canvas.views.remove(component)
			this.view = null
		}
		if (this.lastPlaced && next === this.afterwards) {
			this.canvas.editor.selection.set([this.lastPlaced.data.id])
		}
		this.lastPlaced = null
		this.canvas.snapping.showSnapPoints(false)
		this.canvas.cursor.visible = false
	}

	public move(event: MouseEvent | TouchEvent) {
		if (!this.view) return
		const point = this.pointOf(event)
		this.view.placeMove(point, event)
		this.canvas.snapping.showSnapPoints(!event.shiftKey)
		this.canvas.snapping.recalculateAdditionalSnapPoints()
		this.canvas.cursor.moveTo(point)
	}

	public up(event: MouseEvent | TouchEvent, onCanvas: boolean) {
		if (!this.view || !onCanvas) return
		if (!(event instanceof MouseEvent)) {
			// a finger is at a new place without a move before
			this.move(event)
		}
		if (this.view.placeStep(this.pointOf(event), event)) {
			this.complete(event instanceof MouseEvent)
		}
		this.canvas.snapping.recalculateAdditionalSnapPoints()
	}

	public finish() {
		this.complete(true)
	}

	public rotate(degrees: number) {
		this.view?.placeRotate(degrees)
	}

	public flip(horizontal: boolean) {
		this.view?.placeFlip(horizontal)
	}

	/** @param goesOn whether the next one of the same kind follows. Not after a touch: it has no Escape key. */
	private complete(goesOn: boolean) {
		const component = this.view
		if (!component) return
		component.placeFinish()
		this.canvas.snapping.showSnapPoints(false)
		this.view = null
		// not e.g. a wire with one point
		if (component.isPlaced) {
			component.makeDraggable()
			this.canvas.views.add(component)
		}
		this.canvas.editor.history.commit()

		if (goesOn) {
			this.lastPlaced = component
			this.begin(this.next(component.data))
		} else {
			this.tools.switchTo(this.afterwards)
		}
	}

	/** A symbol is turned and mirrored like the last one */
	private next(last: Component): AnyComponent {
		const component = this.create()
		if (component.kind !== "node") return component
		const { rotation, scale } = last as NodeSymbol
		return { ...component, rotation, scale }
	}

	private pointOf(event: MouseEvent | TouchEvent): SVG.Point {
		const point = this.canvas.pointOf(event)
		return event.shiftKey ? point : this.canvas.snapping.snapPoint(point, this.view)
	}
}
