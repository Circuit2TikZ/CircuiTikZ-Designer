import * as SVG from "@svgdotjs/svg.js"
import { type SnappingInfo, SnapPoint } from "../snapping/snapPoint"
import type { Component } from "../../model/component"
import * as twoPoints from "../../model/geometry/twoPoints"
import type { Vector } from "../../model/values"
import { resizeHandle } from "../selectionHelper"
import { ComponentView } from "./componentView"

/** What all components between two points have in common: how they are placed, moved and dragged at their ends */
export abstract class TwoPointView<C extends Component & twoPoints.TwoPoints> extends ComponentView<C> {
	public override readonly isPlacedByPoints = true
	private handles: SVG.Element[] = []
	/** How many of the two points are placed */
	private placedPoints = 0

	protected createEndSnapPoints(): SnapPoint[] {
		return [0, 1].map(() => new SnapPoint(this, null, new SVG.Point(0, 0)))
	}

	/** The points are the only fields that a move changes */
	private movePoints(points: twoPoints.TwoPoints) {
		this.change(points as Partial<C>)
	}

	protected recalculateResizePoints(): void {
		this.handles.forEach((handle, i) => handle.center(this.data.points[i].x, this.data.points[i].y))
	}

	private resizable(enable: boolean) {
		if (enable === this.handles.length > 0) {
			return
		}
		if (enable) {
			this.handles = [0, 1].map((index) => {
				const handle = resizeHandle(this.canvas.marks)
				handle.node.style.cursor = "move"
				let before: Vector
				this.canvas.targets.add({
					element: handle,
					component: this,
					handle: {
						dragStart: () => {
							before = this.data.points[index]
						},
						dragMove: (pos) =>
							this.movePoints(twoPoints.movePoint(this.data, index, { x: pos.x, y: pos.y })),
						dragEnd: () => !new SVG.Point(before).eq(new SVG.Point(this.data.points[index])),
					},
				})
				return handle
			})
			this.recalculateResizePoints()
		} else {
			for (const handle of this.handles) {
				this.canvas.targets.remove(handle)
				handle.remove()
			}
			this.handles = []
		}
	}

	public viewSelected(show: boolean): void {
		super.viewSelected(show)
		this.resizable(this.isSelected && show && this.canvas.editor.selection.size === 1)
	}

	/** The first two are always the two ends */
	public recalculateSnappingPoints(): void {
		const matrix = this.getTransformMatrix()
		const toLocal = matrix.inverse()
		this.data.points.forEach((point, i) =>
			this.snappingPoints[i].updateRelPosition(new SVG.Point(point).transform(toLocal))
		)
		super.recalculateSnappingPoints(matrix)
	}

	public getSnappingInfo(): SnappingInfo {
		if (this.finishedPlacing) {
			return { trackedSnappingPoints: this.snappingPoints, additionalSnappingPoints: [] }
		}
		return {
			trackedSnappingPoints: [],
			additionalSnappingPoints: this.placedPoints > 0 ? [new SnapPoint(this, "", new SVG.Point())] : [],
		}
	}

	public placeMove(pos: SVG.Point, ev?: Event): void {
		if (this.placedPoints > 0) {
			this.movePoints(twoPoints.movePoint(this.data, 1, { x: pos.x, y: pos.y }))
		}
	}

	public placeStep(pos: SVG.Point, ev?: Event): boolean {
		if (this.finishedPlacing) {
			return true
		}
		const point = { x: pos.x, y: pos.y }
		if (this.placedPoints === 0) {
			this.placedPoints = 1
			this.visualization.show()
			this.movePoints({ points: [point, point] })
			return false
		}
		if (!pos.eq(new SVG.Point(this.data.points[0]))) {
			this.placeMove(pos, ev)
			this.placedPoints = 2
		}
		return true
	}

	public placeFinish(): void {
		if (this.finishedPlacing) {
			return
		}
		if (this.placedPoints < 2) {
			// e.g. Enter after the first click
			this.canvas.views.remove(this)
			return
		}
		this.finishedPlacing = true
		this.redraw()
	}

	public remove(): void {
		this.resizable(false)
		super.remove()
	}
}
