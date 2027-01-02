import * as SVG from "@svgdotjs/svg.js"
import type { CarryingTool } from "../../commands/app"
import { boundsOf, flip, moveBy, rotate } from "../../commands/arrange"
import type { Tool, Toolbox } from "../../editor/toolbox"
import type { ComponentId } from "../../model/component"
import { middleOfBox } from "../../model/geometry/points"
import type { Canvas } from "../canvas"
import { plain } from "../views/boxView"
import type { ComponentView } from "../views/componentView"

/** How far several pasted at the same place are from each other */
const NEXT = 20

/**
 * New components hang on the mouse until a click places them, e.g. pasted ones. They are already in the document, but only
 * an undo step when they are placed. Without a mouse, they are placed in the middle of the view at once.
 */
export class CarryTool implements CarryingTool {
	public readonly name = "carry"
	private ids: readonly ComponentId[] = []
	/** The one that snaps, and where it is from the mouse */
	private held: { component: ComponentView; offset: SVG.Point } | null = null
	/** The last event of a mouse, a pen or a finger, wherever it was */
	private pointer: PointerEvent | null = null
	/** Where components were placed without a mouse, and how often */
	private placed = { middle: new SVG.Point(), count: 0 }

	constructor(
		private readonly canvas: Canvas,
		private readonly tools: Toolbox,
		private readonly afterwards: Tool
	) {
		for (const type of ["pointermove", "pointerdown"] as const) {
			window.addEventListener(type, (event) => (this.pointer = event), { capture: true, passive: true })
		}
		const { document, history } = canvas.editor
		// another action has made them a step, e.g. a change in the panel, or has removed them
		history.subscribe(() => this.release())
		document.subscribe(() => {
			if (!this.ids.every((id) => document.has(id))) this.release()
		})
	}

	/**
	 * @param add adds the components to the document, but makes no undo step
	 * @throws if they can't be added or drawn. Then nothing of them is left.
	 */
	public carry(add: () => readonly ComponentId[]) {
		// first, what is going on ends, also other components that are carried
		this.tools.switchTo(this.afterwards)
		this.afterwards.cancel?.()
		try {
			const ids = add()
			if (ids.length > 0) this.begin(ids)
		} catch (error) {
			this.letGo()
			this.tools.switchTo(this.afterwards)
			this.canvas.editor.selection.clear()
			this.canvas.editor.history.revert()
			throw error
		}
	}

	private begin(ids: readonly ComponentId[]) {
		const { editor, snapping, svg } = this.canvas
		this.tools.switchTo(this)
		editor.selection.set(ids)
		this.ids = ids
		this.hold()
		const hasMouse = this.pointer ? this.pointer.pointerType === "mouse" : !matchMedia("(pointer: coarse)").matches
		if (hasMouse) {
			svg.node.classList.add("dragging")
			// Enter places them, and would also click a button that still has the focus
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
			const isOnCanvas = this.pointer && svg.node.matches(":hover")
			this.moveTo(isOnCanvas ? this.canvas.pointOf(this.pointer) : this.middleOfView())
			snapping.showSnapPoints()
		} else {
			this.moveTo(this.freePlace())
			this.finish()
		}
	}

	public move(event: MouseEvent | TouchEvent) {
		if (!this.held) return
		this.moveTo(this.canvas.pointOf(event), !event.shiftKey)
		this.canvas.snapping.showSnapPoints(!event.shiftKey)
	}

	public up(event: MouseEvent | TouchEvent, onCanvas: boolean) {
		if (!onCanvas) return
		// a finger is at a new place without a move before
		this.move(event)
		this.finish()
	}

	/** Places them where they are */
	public finish() {
		const { ids } = this
		if (ids.length === 0) return
		this.letGo()
		this.canvas.views.getAll(ids).forEach((view) => view.recalculateSnappingPoints())
		this.tools.switchTo(this.afterwards)
		this.canvas.editor.selection.set(ids)
		this.canvas.editor.history.commit()
	}

	public closeStep() {
		this.finish()
	}

	/** Without placing them they are gone, like a new component */
	public stop() {
		if (this.ids.length === 0) return
		this.letGo()
		this.canvas.editor.selection.clear()
		this.canvas.editor.history.revert()
	}

	public rotate(degrees: number) {
		rotate(this.canvas.editor, this.ids, degrees)
		this.hold()
	}

	public flip(horizontal: boolean) {
		flip(this.canvas.editor, this.ids, horizontal)
		this.hold()
	}

	/** Takes them at their common middle. The component that is the nearest to it snaps. */
	private hold() {
		const { x, y } = middleOfBox(boundsOf(this.canvas.editor, this.ids))
		const middle = new SVG.Point(x, y)
		const distance = (view: ComponentView) => view.position.sub(middle).abs()
		const component = this.canvas.views
			.getAll(this.ids)
			.reduce((nearest, each) => (distance(each) < distance(nearest) ? each : nearest))
		this.held = { component, offset: component.position.sub(middle) }
		this.canvas.snapping.updateSnapPoints(component)
	}

	private moveTo(middle: SVG.Point, snaps = true) {
		const { component, offset } = this.held
		const { snapping, editor } = this.canvas
		const point = middle.add(offset)
		const position = snaps ? snapping.snapPoint(point, component) : point
		moveBy(editor, this.ids, plain(position.sub(component.position)))
		snapping.recalculateAdditionalSnapPoints()
	}

	private middleOfView(): SVG.Point {
		const { cx, cy } = this.canvas.svg.viewbox()
		return new SVG.Point(cx, cy)
	}

	/** The middle of the view, or next to it if something was placed there before: it would be hidden */
	private freePlace(): SVG.Point {
		const middle = this.middleOfView()
		const isSame = middle.x === this.placed.middle.x && middle.y === this.placed.middle.y
		const count = isSame ? this.placed.count + 1 : 0
		this.placed = { middle, count }
		return middle.add(new SVG.Point(count * NEXT, count * NEXT))
	}

	private letGo() {
		this.ids = []
		this.held = null
		this.canvas.snapping.showSnapPoints(false)
		this.canvas.svg.node.classList.remove("dragging")
	}

	/** They stay as they are */
	private release() {
		if (this.ids.length === 0) return
		const selected = this.canvas.editor.selection.ids
		this.letGo()
		this.tools.switchTo(this.afterwards)
		this.canvas.editor.selection.set(selected)
	}
}
