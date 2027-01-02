import * as SVG from "@svgdotjs/svg.js"
import { flip, moveBy, moveTo, rotate } from "../../commands/arrange"
import { defaultStroke } from "../../model/color"
import type { Canvas } from "../canvas"
import { isControl } from "../keys"
import type { ComponentView } from "../views/componentView"
import type { ComponentId } from "../../model/component"
import type { SelectionMode } from "../../state/selection"
import type { Tool } from "../../editor/toolbox"
import { plain } from "../views/boxView"
import type { DragTarget } from "./dragTargets"
import { outermost, screenPointOf, Stack } from "./stack"

interface Drag {
	readonly target: DragTarget
	/** What the mouse was pressed on. Another one than the target if that is buried. */
	readonly pressed: ComponentView
	/** From the mouse to the point that is moved */
	readonly offset: SVG.Point
	/** Where the mouse was last */
	last: SVG.Point
	hasMoved: boolean
}

interface SelectionBox {
	readonly start: SVG.Point
	readonly mode: SelectionMode
}

/** What a drag moves: the component or the group around it that is selected, otherwise the outermost group */
function movedWith(component: ComponentView): ComponentView {
	for (let each = component; each; each = each.parentGroup) {
		if (each.isSelected) return each
	}
	return outermost(component)
}

function modeOf(event: MouseEvent | TouchEvent): SelectionMode {
	if (event.shiftKey) return "add"
	return isControl(event) ? "remove" : "replace"
}

/** Selects with a click or a box, moves components, and drags their handles */
export class SelectTool implements Tool {
	public readonly name = "select"
	private drag: Drag | null = null
	private box: SelectionBox | null = null
	private readonly rectangle: SVG.Rect
	/** Where the mouse button was pressed */
	private textInput: HTMLElement | null = null
	private hovered: ComponentView | null = null
	private readonly stack: Stack

	constructor(private readonly canvas: Canvas) {
		this.stack = new Stack(canvas)
		this.rectangle = canvas.marks
			.rect(0, 0)
			.stroke({ width: 0.5, color: defaultStroke })
			.fill("none")
			.id("selectionRectangle")
			.addClass("pointerNone")
		// The mouse is pressed in a field and released over the canvas: that shouldn't take the focus away
		document.addEventListener("mousedown", ({ target }) => {
			const isText =
				target instanceof HTMLElement && target.matches("textarea, input[type=text], input[type=number]")
			this.textInput = isText ? target : null
		})
		document.addEventListener("mouseup", () => (this.textInput = null))

		canvas.targets.onRemove = (target) => {
			if (this.drag?.target === target) {
				// Not if the component itself is removed: that is the step
				this.endDrag(null, this.canvas.editor.document.has(outermost(target.component).data.id))
			}
		}
	}

	public get followsOutside(): boolean {
		return this.drag !== null
	}

	public stop() {
		this.cancel()
		this.setHovered(null)
		this.canvas.editor.selection.clear()
	}

	public down(event: MouseEvent | TouchEvent) {
		if (this.drag || this.box) return
		const target = this.canvas.targets.at(event.target as Element)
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
		} else if (this.stack.isCurrent) {
			// on and off a buried component, the element under the mouse can be the same
			this.hover(event.target as Element, event)
		}
	}

	public up(event: MouseEvent | TouchEvent, onCanvas: boolean) {
		if (this.drag) {
			this.moveDrag(event)
			this.endDrag(event)
		} else if (onCanvas) {
			// text was selected with the mouse, and it ended here
			this.textInput?.focus()
		}
		if (this.box) {
			this.select(this.componentsInBox(), this.box.mode)
			this.endBox()
		}
	}

	public cancel() {
		this.closeStep()
		if (this.box) {
			this.endBox()
			this.canvas.views.showSelection()
		}
	}

	public closeStep() {
		if (this.drag) this.endDrag(null)
	}

	public rotate(degrees: number) {
		const { editor } = this.canvas
		if (editor.selection.size > 0) {
			editor.step(() => rotate(editor, editor.selection.ids, degrees))
		}
	}

	public flip(horizontal: boolean) {
		const { editor } = this.canvas
		if (editor.selection.size > 0) {
			editor.step(() => flip(editor, editor.selection.ids, horizontal))
		}
	}

	//---------------------------------------------------- hovering -----------------------------------------------------

	public hover(element: Element | null, event?: MouseEvent | TouchEvent) {
		// what is dragged stays marked, and nothing else is
		if (this.drag) return
		const target = this.canvas.targets.at(element instanceof Element ? element : null)
		const component = (target && event ? this.stack.draggedAt(screenPointOf(event), target) : target)?.component
		this.setHovered(component ? movedWith(component) : null)
	}

	/** Marks a component as if the mouse was on it, also a single member of a group. Null for none. */
	public hoverComponent(id: ComponentId | null) {
		this.setHovered(this.canvas.views.get(id))
	}

	private setHovered(component: ComponentView | null) {
		if (component === this.hovered) return
		if (this.hovered) this.hovered.isHovered = false
		this.hovered = component
		if (component) component.isHovered = true
	}

	//---------------------------------------------------- dragging -----------------------------------------------------

	private startDrag(pressedTarget: DragTarget, event: MouseEvent | TouchEvent) {
		const target = this.stack.draggedAt(screenPointOf(event), pressedTarget)
		const pressed = pressedTarget.component
		const { component, element, handle } = target
		const last = this.canvas.pointOf(event)
		element.node.classList.add("dragging")
		this.canvas.svg.node.classList.add("dragging")
		if (handle?.isFree) {
			this.drag = { target, pressed, offset: new SVG.Point(0, 0), last, hasMoved: false }
			handle.dragStart(last)
			return
		}
		this.canvas.snapping.updateSnapPoints(movedWith(component), Boolean(handle))
		if (handle) {
			const { cx, cy } = element.bbox()
			const middle = new SVG.Point(cx, cy)
			this.drag = { target, pressed, offset: middle.sub(last), last, hasMoved: false }
			if (!event.shiftKey) {
				// marks where it is snapped
				this.canvas.snapping.snapPoint(middle, component)
			}
			handle.dragStart(last)
			this.canvas.snapping.recalculateAdditionalSnapPoints()
		} else {
			this.drag = { target, pressed, offset: component.position.sub(last), last, hasMoved: false }
		}
	}

	private moveDrag(event: MouseEvent | TouchEvent) {
		const { drag } = this
		const { component, handle } = drag.target
		const mouse = this.canvas.pointOf(event)
		if (mouse.x === drag.last.x && mouse.y === drag.last.y) return
		drag.last = mouse
		drag.hasMoved = true
		if (handle?.isFree) {
			handle.dragMove(mouse, event)
			return
		}

		const point = mouse.add(drag.offset)
		const position = event.shiftKey ? point : this.canvas.snapping.snapPoint(point, component)
		this.canvas.snapping.showSnapPoints(!event.shiftKey)
		if (handle) {
			handle.dragMove(position, event)
		} else {
			const delta = position.sub(component.position)
			const moved = movedWith(component)
			if (moved.isSelected) {
				moveBy(this.canvas.editor, this.canvas.editor.selection.ids, plain(delta))
			} else {
				// not by the delta: this way, it is exactly on the grid
				const place = moved === component ? position : moved.position.add(delta)
				moveTo(this.canvas.editor, moved.data.id, plain(place))
			}
		}
		this.canvas.snapping.recalculateAdditionalSnapPoints()
	}

	/** @param event null if it is interrupted: what was moved until now stays */
	private endDrag(event: MouseEvent | TouchEvent | null, isStep = true) {
		const { target, pressed, hasMoved } = this.drag
		const { element, handle } = target
		const component = movedWith(target.component)
		// first, a click can remove the handle
		this.drag = null

		// the handle of several components belongs to none of them
		if (!hasMoved && event && !(handle && this.canvas.editor.selection.size > 1)) {
			this.click(movedWith(pressed), event)
		}
		element.node.classList.remove("dragging")
		this.canvas.svg.node.classList.remove("dragging")
		// the mouse can be over something else now
		this.hover([...this.canvas.svg.node.querySelectorAll(":hover")].at(-1) ?? null, event ?? undefined)
		this.canvas.snapping.showSnapPoints(false)

		const isChanged = handle ? handle.dragEnd() : true
		// only now: while it is moved, its own points are part of the snapping
		const moved = component.isSelected ? this.canvas.views.selected : [component]
		moved.forEach((each) => each.recalculateSnappingPoints())
		if (isStep && hasMoved && isChanged) {
			this.canvas.editor.history.commit()
		}
	}

	private click(component: ComponentView, event: MouseEvent | TouchEvent) {
		const { selection } = this.canvas.editor
		const mode = modeOf(event)
		if (mode === "replace" && component.isSelected && selection.size > 1) {
			// a click on the reference again removes it
			selection.setReference(selection.reference === component.data.id ? null : component.data.id)
		} else {
			// Another click on a component of a group that is selected on its own selects the whole group
			this.select([mode === "replace" ? this.stack.next(screenPointOf(event), component) : component], mode)
		}
	}

	private select(components: ComponentView[], mode: SelectionMode) {
		const { selection } = this.canvas.editor
		const ids = components.map(({ data }) => data.id)
		if (mode === "replace") selection.set(ids)
		else if (mode === "add") selection.add(ids)
		else selection.remove(ids)
	}

	//-------------------------------------------------- selection box --------------------------------------------------

	private startBox(event: MouseEvent | TouchEvent) {
		const start = this.canvas.pointOf(event)
		// with both keys, it is a new selection
		this.box = { start, mode: event.shiftKey && isControl(event) ? "replace" : modeOf(event) }
		this.canvas.marks.put(this.rectangle) // in front
		this.rectangle.move(start.x, start.y)
	}

	private moveBox(event: MouseEvent | TouchEvent) {
		const { start, mode } = this.box
		const { x, y } = this.canvas.pointOf(event)
		this.rectangle
			.move(Math.min(x, start.x), Math.min(y, start.y))
			.attr({ width: Math.abs(x - start.x), height: Math.abs(y - start.y) })

		const { editor, views } = this.canvas
		const planned = editor.selection.plan(
			mode,
			this.componentsInBox().map(({ data }) => data.id)
		)
		for (const component of new Set([...views.all, ...views.selected])) {
			component.viewSelected(planned.has(component.data.id))
		}
	}

	private endBox() {
		this.box = null
		this.rectangle.size(0, 0)
		this.canvas.editor.selection.endPlan()
	}

	/** Nothing after a click without moving. Doesn't use `bbox()`: for an empty rectangle, Chromium's is at (0, 0). */
	private componentsInBox(): ComponentView[] {
		const [x, y, width, height] = ["x", "y", "width", "height"].map((name) => +this.rectangle.attr(name))
		if (width == 0 && height == 0) return []
		const box = new SVG.Box(x, y, width, height)
		return this.canvas.views.all.filter((each) => each.isInsideSelectionRectangle(box))
	}
}
