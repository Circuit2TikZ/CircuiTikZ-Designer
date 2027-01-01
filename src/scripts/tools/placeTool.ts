import type * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	type CircuitComponent,
	WireComponent,
	componentViews,
	createView,
	currentEditor,
	MainController,
	PropertyController,
	SnapController,
	SnapCursorController,
} from "../internal"
import type { Tool, Toolbox } from "../editor/toolbox"
import type { Component } from "../model/component"
import type { AnyComponent } from "../model/kinds/components"
import type { NodeSymbol } from "../model/kinds/nodeSymbol"

/** Places a new component. It belongs to the tool until it is finished, so it isn't saved or exported. */
export class PlaceTool implements Tool {
	public readonly name = "place"
	private _component: CircuitComponent | null = null
	/** Creates the next one */
	private create: () => AnyComponent
	private onlyStraight = false
	/** Will be selected at the end */
	private lastPlaced: CircuitComponent | null = null

	constructor(
		private readonly tools: () => Toolbox,
		private readonly afterwards: Tool
	) {}

	public get component(): CircuitComponent | null {
		return this._component
	}

	/** Ends what is going on, also a drag, before the component is created */
	/** @param onlyStraight for a wire: whether all its segments are straight */
	public place(create: () => AnyComponent, onlyStraight = false) {
		if (this.tools().active === this) {
			this.stop(this)
		} else {
			this.tools().switchTo(this)
		}
		this.create = create
		this.onlyStraight = onlyStraight
		this.begin(create())
		this.tools().notify()
	}

	private begin(data: AnyComponent) {
		const component = createView(data)
		if (component instanceof WireComponent) component.onlyStraight = this.onlyStraight
		this._component = component
		SnapController.instance.updateSnapPoints(component, false)
		SnapController.instance.showSnapPoints()
		PropertyController.instance.update()

		// at once at the mouse
		const position = CanvasController.instance.lastCanvasPoint
		component.placeMove(position)
		SnapCursorController.instance.moveTo(SnapController.instance.snapPoint(position, component))
		SnapController.instance.recalculateAdditionalSnapPoints()
	}

	public stop(next: Tool) {
		const component = this._component
		if (component) {
			component.placeFinish()
			MainController.instance.removeComponent(component)
			this._component = null
		}
		if (this.lastPlaced && next === this.afterwards) {
			currentEditor.selection.set([this.lastPlaced.data.id])
		}
		this.lastPlaced = null
		SnapController.instance.showSnapPoints(false)
		SnapCursorController.instance.visible = false
	}

	public move(event: MouseEvent | TouchEvent) {
		if (!this._component) return
		const point = this.pointOf(event)
		this._component.placeMove(point, event)
		SnapController.instance.showSnapPoints(!event.shiftKey)
		SnapController.instance.recalculateAdditionalSnapPoints()
		SnapCursorController.instance.moveTo(point)
	}

	public up(event: MouseEvent | TouchEvent, onCanvas: boolean) {
		if (!this._component || !onCanvas) return
		if (!(event instanceof MouseEvent)) {
			// a finger is at a new place without a move before
			this.move(event)
		}
		if (this._component.placeStep(this.pointOf(event), event)) {
			this.complete(event instanceof MouseEvent)
		}
		SnapController.instance.recalculateAdditionalSnapPoints()
	}

	public finish() {
		this.complete(true)
	}

	public rotate(degrees: number) {
		this._component?.placeRotate(degrees)
	}

	public flip(horizontal: boolean) {
		this._component?.placeFlip(horizontal)
	}

	/** @param goesOn whether the next one of the same kind follows. Not after a touch: it has no Escape key. */
	private complete(goesOn: boolean) {
		const component = this._component
		if (!component) return
		component.placeFinish()
		SnapController.instance.showSnapPoints(false)
		this._component = null
		// not e.g. a wire with one point
		if (component.isPlaced) {
			component.makeDraggable()
			componentViews.add(component)
		}
		currentEditor.history.commit()

		if (goesOn) {
			this.lastPlaced = component
			this.begin(this.next(component.data))
		} else {
			this.tools().switchTo(this.afterwards)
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
		const point = CanvasController.eventToPoint(event, false)
		return event.shiftKey ? point : SnapController.instance.snapPoint(point, this._component)
	}
}
