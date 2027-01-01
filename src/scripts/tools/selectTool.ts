import * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	type CircuitComponent,
	componentViews,
	currentEditor,
	defaultStroke,
	MainController,
	PropertyController,
	SnapController,
} from "../internal"
import { flip, moveBy, moveTo, rotate } from "../commands/arrange"
import type { Tool } from "../editor/toolbox"
import { plain } from "../components/boxComponent"
import { type DragTarget, dragTargets } from "./dragTargets"

interface Drag {
	readonly target: DragTarget
	/** From the mouse to the point that is moved */
	readonly offset: SVG.Point
	/** Where the mouse was last */
	last: SVG.Point
	hasMoved: boolean
}

/** What a click or a box does with the selection */
type SelectionMode = "replace" | "add" | "remove"

interface SelectionBox {
	readonly start: SVG.Point
	readonly mode: SelectionMode
}

/** The component itself, or the outermost group it is in */
function outermost(component: CircuitComponent): CircuitComponent {
	while (component.parentGroup) component = component.parentGroup
	return component
}

function modeOf(event: MouseEvent | TouchEvent): SelectionMode {
	const ctrl = event.ctrlKey || (MainController.instance.isMac && event.metaKey)
	if (event.shiftKey) return "add"
	return ctrl ? "remove" : "replace"
}

function select(components: CircuitComponent[], mode: SelectionMode) {
	const { selection } = currentEditor
	const ids = components.map(({ data }) => data.id)
	if (mode === "replace") selection.set(ids)
	else if (mode === "add") selection.add(ids)
	else selection.remove(ids)
}

/** Selects with a click or a box, moves components, and drags their handles */
export class SelectTool implements Tool {
	public readonly name = "select"
	private drag: Drag | null = null
	private box: SelectionBox | null = null
	private rectangle: SVG.Rect
	private hovered: CircuitComponent | null = null

	constructor() {
		dragTargets.onRemove = (target) => {
			if (this.drag?.target === target) {
				// Not if the component itself is removed: that is the step
				this.endDrag(null, currentEditor.document.has(outermost(target.component).data.id))
			}
		}
	}

	public get followsOutside(): boolean {
		return this.drag !== null
	}

	public stop() {
		this.cancel()
		this.setHovered(null)
		currentEditor.selection.clear()
	}

	public down(event: MouseEvent | TouchEvent) {
		if (this.drag || this.box) return
		const target = dragTargets.at(event.target as Element)
		if (target) {
			this.startDrag(target, event)
		} else {
			this.startBox(event)
		}
	}

	public move(event: MouseEvent | TouchEvent) {
		if (this.drag) {
			this.moveDrag(event)
		} else if (this.box) {
			this.moveBox(event)
		}
	}

	public up(event: MouseEvent | TouchEvent, onCanvas: boolean) {
		const { draggingFromInput } = CanvasController.instance
		if (this.drag) {
			this.moveDrag(event)
			this.endDrag(event)
		} else if (onCanvas && draggingFromInput) {
			// text was selected with the mouse, and it ended here
			draggingFromInput.focus()
			return
		}
		if (this.box) {
			select(this.componentsInBox(), this.box.mode)
			this.endBox()
		} else if (!onCanvas) {
			return
		}
		PropertyController.instance.update()
	}

	public cancel() {
		this.closeStep()
		if (this.box) {
			this.endBox()
			componentViews.showSelection()
		}
	}

	public closeStep() {
		if (this.drag) this.endDrag(null)
	}

	public rotate(degrees: number) {
		const { selection } = currentEditor
		if (selection.size > 0) {
			currentEditor.step(() => rotate(currentEditor, selection.ids, degrees))
		}
	}

	public flip(horizontal: boolean) {
		const { selection } = currentEditor
		if (selection.size > 0) {
			currentEditor.step(() => flip(currentEditor, selection.ids, horizontal))
		}
	}

	//---------------------------------------------------- hovering -----------------------------------------------------

	public hover(element: Element | null) {
		// what is dragged stays marked, and nothing else is
		if (this.drag) return
		const component = dragTargets.at(element)?.component
		this.setHovered(component ? outermost(component) : null)
	}

	private setHovered(component: CircuitComponent | null) {
		if (component === this.hovered) return
		if (this.hovered) this.hovered.isHovered = false
		this.hovered = component
		if (component) component.isHovered = true
	}

	//---------------------------------------------------- dragging -----------------------------------------------------

	private startDrag(target: DragTarget, event: MouseEvent | TouchEvent) {
		const { component, element, handle } = target
		const last = CanvasController.eventToPoint(event, false)
		element.node.classList.add("dragging")
		CanvasController.instance.canvas.node.classList.add("dragging")
		SnapController.instance.updateSnapPoints(outermost(component), Boolean(handle))
		if (handle) {
			const { cx, cy } = element.bbox()
			const middle = new SVG.Point(cx, cy)
			this.drag = { target, offset: middle.sub(last), last, hasMoved: false }
			if (!event.shiftKey) {
				// marks where it is snapped
				SnapController.instance.snapPoint(middle, component)
			}
			handle.dragStart()
			SnapController.instance.recalculateAdditionalSnapPoints()
		} else {
			this.drag = { target, offset: component.position.sub(last), last, hasMoved: false }
		}
	}

	private moveDrag(event: MouseEvent | TouchEvent) {
		const { drag } = this
		const { component, handle } = drag.target
		const mouse = CanvasController.eventToPoint(event, false)
		if (mouse.x === drag.last.x && mouse.y === drag.last.y) return
		drag.last = mouse
		drag.hasMoved = true

		const point = mouse.add(drag.offset)
		const position = event.shiftKey ? point : SnapController.instance.snapPoint(point, component)
		SnapController.instance.showSnapPoints(!event.shiftKey)
		if (handle) {
			handle.dragMove(position, event)
		} else {
			const delta = position.sub(component.position)
			const moved = outermost(component)
			if (moved.isSelected) {
				moveBy(currentEditor, currentEditor.selection.ids, plain(delta))
			} else {
				// not by the delta: this way, it is exactly on the grid
				const place = moved === component ? position : moved.position.add(delta)
				moveTo(currentEditor, moved.data.id, plain(place))
			}
		}
		SnapController.instance.recalculateAdditionalSnapPoints()
	}

	/** @param event null if it is interrupted: what was moved until now stays */
	private endDrag(event: MouseEvent | TouchEvent | null, isStep = true) {
		const { target, hasMoved } = this.drag
		const { element, handle } = target
		const component = outermost(target.component)
		// first, a click can remove the handle
		this.drag = null

		if (!hasMoved && event) {
			this.click(component, modeOf(event))
		}
		element.node.classList.remove("dragging")
		CanvasController.instance.canvas.node.classList.remove("dragging")
		// the mouse can be over something else now
		this.hover([...CanvasController.instance.canvas.node.querySelectorAll(":hover")].at(-1) ?? null)
		SnapController.instance.showSnapPoints(false)
		if (event && !handle && !(event instanceof MouseEvent)) {
			this.openContextMenu(element, event)
		}

		const isChanged = handle ? handle.dragEnd() : true
		// only now: while it is moved, its own points are part of the snapping
		const moved = component.isSelected ? componentViews.selected : [component]
		moved.forEach((each) => each.recalculateSnappingPoints())
		if (isStep && hasMoved && isChanged) {
			currentEditor.history.commit()
		}
	}

	private click(component: CircuitComponent, mode: SelectionMode) {
		const { selection } = currentEditor
		if (mode === "replace" && component.isSelected && selection.size > 1) {
			// a click on the reference again removes it
			selection.setReference(selection.reference === component.data.id ? null : component.data.id)
		} else {
			select([component], mode)
		}
	}

	private openContextMenu(element: SVG.Element, { changedTouches: [{ clientX, clientY }] }: TouchEvent) {
		const event = new PointerEvent("contextmenu", { clientX, clientY })
		Promise.resolve().then(() => element.node.dispatchEvent(event))
	}

	//-------------------------------------------------- selection box --------------------------------------------------

	/** Creates the rectangle that shows the box */
	public addTo(canvas: SVG.Svg) {
		this.rectangle = canvas
			.rect(0, 0)
			.stroke({ width: 0.5, color: defaultStroke })
			.fill("none")
			.id("selectionRectangle")
			.addClass("pointerNone")
	}

	private startBox(event: MouseEvent | TouchEvent) {
		const start = CanvasController.eventToPoint(event, false)
		// with both keys, it is a new selection
		const ctrl = event.ctrlKey || (MainController.instance.isMac && event.metaKey)
		this.box = { start, mode: event.shiftKey && ctrl ? "replace" : modeOf(event) }
		CanvasController.instance.canvas.put(this.rectangle) // in front
		this.rectangle.move(start.x, start.y)
	}

	private moveBox(event: MouseEvent | TouchEvent) {
		const { start, mode } = this.box
		const { x, y } = CanvasController.eventToPoint(event, false)
		this.rectangle
			.move(Math.min(x, start.x), Math.min(y, start.y))
			.attr({ width: Math.abs(x - start.x), height: Math.abs(y - start.y) })

		const inside = new Set(this.componentsInBox())
		for (const component of MainController.instance.placedComponents) {
			component.viewSelected(
				mode === "replace" ? inside.has(component)
				: mode === "add" ? component.isSelected || inside.has(component)
				: component.isSelected && !inside.has(component)
			)
		}
	}

	private endBox() {
		this.box = null
		this.rectangle.size(0, 0)
	}

	/** Nothing after a click without moving. Doesn't use `bbox()`: for an empty rectangle, Chromium's is at (0, 0). */
	private componentsInBox(): CircuitComponent[] {
		const [x, y, width, height] = ["x", "y", "width", "height"].map((name) => +this.rectangle.attr(name))
		if (width == 0 && height == 0) return []
		const box = new SVG.Box(x, y, width, height)
		return MainController.instance.placedComponents.filter((each) => each.isInsideSelectionRectangle(box))
	}
}
