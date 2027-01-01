import * as SVG from "@svgdotjs/svg.js"
import { MainController, SelectionController, SnapCursorController, SnapPoint, type SnappingInfo } from "../internal"
import type { Component } from "../model/component"
import * as twoPoints from "../model/geometry/twoPoints"
import type { Vector } from "../model/values"
import { dragTargets } from "../tools/dragTargets"
import { resizeSVG } from "../utils/selectionHelper"
import { ModelComponent } from "./modelComponent"

/** What all components between two points have in common: how they are placed, moved and dragged at their ends */
export abstract class TwoPointComponent<C extends Component & twoPoints.TwoPoints> extends ModelComponent<C> {
	private handles: SVG.Element[] = []
	/** How many of the two points are placed */
	private placedPoints = 0

	protected createEndSnapPoints(): SnapPoint[] {
		return [0, 1].map(() => new SnapPoint(this, null, new SVG.Point(0, 0)))
	}

	constructor() {
		super()
		SnapCursorController.instance.visible = true
	}

	/** The points are the only fields that a move changes */
	private movePoints(points: twoPoints.TwoPoints) {
		this.move(points as Partial<C>)
	}

	public moveRel(delta: SVG.Point): void {
		this.movePoints(twoPoints.moveBy(this.data, delta))
	}

	public moveTo(position: SVG.Point): void {
		this.moveRel(position.sub(this.position))
	}

	public rotate(angleDeg: number): void {
		// the panel can depend on the direction, e.g. the default position of a voltage
		this.change(twoPoints.rotateBy(this.data, angleDeg) as Partial<C>)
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
				const handle = resizeSVG()
				handle.node.style.cursor = "move"
				let before: Vector
				dragTargets.add({
					element: handle,
					component: this,
					handle: {
						dragStart: () => {
							before = this.data.points[index]
						},
						dragMove: (pos) =>
							this.movePoints(twoPoints.movePoint(this.data, index, { x: pos.x, y: pos.y })),
						dragEnd: () => {
							this.update()
							return !new SVG.Point(before).eq(new SVG.Point(this.data.points[index]))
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

	public viewSelected(show: boolean): void {
		super.viewSelected(show)
		this.resizable(this.isSelected && show && SelectionController.instance.currentlySelectedComponents.length == 1)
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
}
