import type * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	type CircuitComponent,
	componentViews,
	MainController,
	PropertyController,
	SelectionController,
	SelectionMode,
	SnapController,
	SnapCursorController,
	Undo,
} from "../internal"
import type { Tool, Toolbox } from "../editor/toolbox"

/** Places a new component. It belongs to the tool until it is finished, so it isn't saved or exported. */
export class PlaceTool implements Tool {
	public readonly name = "place"
	private _component: CircuitComponent | null = null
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
	public place(create: () => CircuitComponent) {
		if (this.tools().active === this) {
			this.stop(this)
		} else {
			this.tools().switchTo(this)
		}
		this.begin(create())
		this.tools().notify()
	}

	private begin(component: CircuitComponent) {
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
			SelectionController.instance.selectComponents([this.lastPlaced], SelectionMode.RESET)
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
		Undo.addState()

		if (goesOn) {
			this.lastPlaced = component
			this.begin(component.copyForPlacement())
		} else {
			this.tools().switchTo(this.afterwards)
		}
	}

	private pointOf(event: MouseEvent | TouchEvent): SVG.Point {
		const point = CanvasController.eventToPoint(event, false)
		return event.shiftKey ? point : SnapController.instance.snapPoint(point, this._component)
	}
}
