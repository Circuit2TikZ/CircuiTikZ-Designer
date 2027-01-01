import * as SVG from "@svgdotjs/svg.js"
import { MainController, SelectionController, SnapCursorController } from "../internal"
import type { Component } from "../model/component"
import type { Box } from "../model/measure"
import { isSamePoint, type Vector } from "../model/values"
import { dragTargets } from "../tools/dragTargets"
import { resizeSVG } from "../utils/selectionHelper"
import { plain } from "./boxComponent"
import { ModelComponent } from "./modelComponent"

/** What wires and polygons have in common: they are placed point by point and have a handle at each one */
export abstract class MultiPointComponent<C extends Component> extends ModelComponent<C> {
	private handles: SVG.Element[] = []
	/** While it is placed, the last point follows the mouse */
	protected isStarted = false

	constructor() {
		super()
		this.snappingPoints = []
		SnapCursorController.instance.visible = true
	}

	protected abstract get points(): readonly Vector[]
	/** Replaces all points by the one where it starts */
	protected abstract startAt(point: Vector): void
	protected abstract addPoint(point: Vector): void
	protected abstract removeLastPoint(): void
	protected abstract movePointTo(index: number, to: Vector, ev?: Event): void

	/** The parts that depend on the points. To be called at the end of `redraw`. */
	protected updatePoints({ min, max }: Box) {
		this._bbox = new SVG.Box(min.x, min.y, max.x - min.x, max.y - min.y)
		this.position = new SVG.Point(this._bbox.cx, this._bbox.cy)
		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints()
		this.recalculateResizePoints()
	}

	public moveTo(position: SVG.Point): void {
		this.moveRel(position.sub(this.position))
	}

	protected recalculateResizePoints(): void {
		this.handles.forEach((handle, i) => handle.center(this.points[i].x, this.points[i].y))
	}

	public viewSelected(show: boolean): void {
		super.viewSelected(show)
		this.resizable(this.isSelected && show && SelectionController.instance.currentlySelectedComponents.length == 1)
	}

	/** Called before the handles are shown */
	protected prepareHandles(): void {}

	private resizable(enable: boolean) {
		if (enable === this.handles.length > 0) {
			return
		}
		if (enable) {
			this.prepareHandles()
			this.handles = this.points.map((_, index) => {
				const handle = resizeSVG()
				handle.node.style.cursor = "move"
				let before: Vector
				dragTargets.add({
					element: handle,
					component: this,
					handle: {
						dragStart: () => {
							before = this.points[index]
						},
						dragMove: (pos, ev) => this.movePointTo(index, plain(pos), ev),
						dragEnd: () => {
							this.update()
							return !isSamePoint(before, this.points[index])
						},
					},
				})
				return handle
			})
			this.recalculateResizePoints()
		} else {
			for (const handle of this.handles) {
				dragTargets.remove(handle)
				handle.remove()
			}
			this.handles = []
		}
	}

	public placeMove(pos: SVG.Point, ev?: Event): void {
		if (this.isStarted) {
			this.movePointTo(this.points.length - 1, plain(pos), ev)
		}
	}

	public placeStep(pos: SVG.Point, ev?: Event): boolean {
		if (this.finishedPlacing) {
			return true
		}
		const point = plain(pos)
		if (!this.isStarted) {
			this.startAt(point)
			this.isStarted = true
		} else if (isSamePoint(this.points.at(-2), point)) {
			// the same point twice ends it
			return true
		}
		this.addPoint(point)
		this.placeMove(pos, ev)
		return false
	}

	public placeFinish(): void {
		if (this.finishedPlacing) {
			return
		}
		if (this.isStarted) {
			// the one at the mouse
			this.removeLastPoint()
			if (this.points.length >= 2 && isSamePoint(this.points.at(-1), this.points.at(-2))) {
				this.removeLastPoint()
			}
		}
		if (!this.isStarted || this.points.length < 2) {
			MainController.instance.removeComponent(this)
			return
		}
		this.finishedPlacing = true
		this.update()
	}

	public remove(): void {
		this.resizable(false)
		super.remove()
	}

	/** Colors are CSS variables, which change with the theme */
	public updateTheme(): void {}
}
