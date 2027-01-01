import * as SVG from "@svgdotjs/svg.js"
import {
	AdjustDragHandler,
	basicDirections,
	CanvasController,
	closestBasicDirection,
	defaultBasicDirection,
	type DirectionInfo,
	MainController,
	SelectionController,
	SnapDragHandler,
	SnapPoint,
	type SnappingInfo,
} from "../internal"
import type { Component } from "../model/component"
import { type NodePlace, rotateBy } from "../model/geometry/nodePlace"
import type { WithSize } from "../model/geometry/size"
import { resizeSVG, selectedBoxWidth } from "../utils/selectionHelper"
import { ModelComponent } from "./modelComponent"

/** The directions which have a point at the edge */
const edges = basicDirections.filter(({ key }) => key !== defaultBasicDirection.key && key !== "center")

/** The point on one of the two diagonals through `start` that is closest to a point: the box becomes a square */
function onDiagonal(pos: SVG.Point, start: SVG.Point): SVG.Point {
	const { x, y } = pos.sub(start)
	return x * y < 0 ?
			new SVG.Point(pos.x - pos.y, pos.y - pos.x).add(start.x + start.y).div(2)
		:	new SVG.Point(start.x - start.y, start.y - start.x).add(pos.x + pos.y).div(2)
}

const isSquare = (ev?: Event) => Boolean(ev && (ev as MouseEvent | TouchEvent).ctrlKey)
const plain = ({ x, y }: SVG.Point) => ({ x, y })

/** What the shapes have in common: how they are placed, moved, turned and resized */
export abstract class BoxComponent<C extends Component & NodePlace & WithSize> extends ModelComponent<C> {
	/** The first corner while it is placed */
	private placePoint: SVG.Point | null = null
	private handles = new Map<DirectionInfo, SVG.Element>()

	constructor() {
		super()
		this.snappingPoints = []
		CanvasController.instance.canvas.add(this.visualization)
	}

	/** Shows the component after it got its first size */
	protected abstract show(): void

	private moveBox(values: Partial<NodePlace & WithSize>) {
		this.move(values as Partial<C>)
	}

	public moveTo(position: SVG.Point): void {
		this.moveBox({ position: plain(position) })
	}

	public moveRel(delta: SVG.Point): void {
		this.moveTo(this.position.add(delta))
	}

	public rotate(angleDeg: number): void {
		this.moveBox(rotateBy(this.data, angleDeg))
	}

	public placeRotate(angleDeg: number): void {
		this.rotate(angleDeg)
	}

	public placeFlip(horizontal: boolean): void {
		this.flip(horizontal)
	}

	/** The parts that depend on the position and the size. To be called at the end of `redraw`. */
	protected updateBox() {
		const { size } = this.data
		this.position = new SVG.Point(this.data.position)
		const matrix = this.getTransformMatrix()
		this._bbox = new SVG.Box(0, 0, size.x, size.y).transform(matrix)
		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints(matrix)
		this.recalculateResizePoints()
	}

	protected recalculateSelectionVisuals(): void {
		const { x, y } = this.data.size
		this.selectionElement
			?.size(x + selectedBoxWidth, y + selectedBoxWidth)
			.center(x / 2, y / 2)
			.transform(this.getTransformMatrix())
	}

	public recalculateSnappingPoints(matrix = this.getTransformMatrix()): void {
		const half = new SVG.Point(this.data.size).div(2)
		if (this.snappingPoints.length === 0) {
			this.snappingPoints = basicDirections
				.filter(({ key }) => key !== defaultBasicDirection.key)
				.map(({ name }) => new SnapPoint(this, name, half))
		}
		this.snappingPoints.forEach((point, i) => {
			// without the "default" direction, which is the first one
			point.updateRelPosition(half.mul(basicDirections[i + 1].direction).add(half))
			point.recalculate(matrix)
		})
	}

	public getSnappingInfo(): SnappingInfo {
		return { trackedSnappingPoints: this.snappingPoints, additionalSnappingPoints: [] }
	}

	protected recalculateResizePoints(): void {
		const half = new SVG.Point(this.data.size).div(2)
		const matrix = this.getTransformMatrix()
		const { rotation, scale } = this.data
		const turn = new SVG.Matrix({ rotate: -rotation, scaleX: scale.x, scaleY: scale.y })
		for (const [{ direction }, handle] of this.handles) {
			const point = half.add(half.mul(direction)).transform(matrix)
			handle.center(point.x, point.y)
			handle.node.style.cursor = closestBasicDirection(direction.transform(turn)).pointer
		}
	}

	public viewSelected(show: boolean): void {
		super.viewSelected(show)
		this.resizable(this.isSelected && show && SelectionController.instance.currentlySelectedComponents.length == 1)
	}

	private resizable(enable: boolean) {
		if (enable === this.handles.size > 0) {
			return
		}
		if (enable) {
			for (const edge of edges) {
				this.handles.set(edge, this.createHandle(edge))
			}
			this.recalculateResizePoints()
		} else {
			for (const handle of this.handles.values()) {
				AdjustDragHandler.snapDrag(this, handle, false)
				handle.remove()
			}
			this.handles.clear()
		}
	}

	private createHandle({ direction }: DirectionInfo): SVG.Element {
		const handle = resizeSVG()
		// Calculated in the coordinates of the box at the start of the drag: there, it isn't turned
		let before: NodePlace & WithSize
		let toLocal: SVG.Matrix
		let start: SVG.Point
		let opposite: SVG.Point
		AdjustDragHandler.snapDrag(this, handle, true, {
			dragStart: () => {
				before = this.data
				toLocal = this.getTransformMatrix().inverse()
				const middle = new SVG.Point(before.position).transform(toLocal)
				const toEdge = direction.mul(new SVG.Point(before.size))
				start = middle.add(toEdge.div(2))
				opposite = middle.add(toEdge.div(-2))
			},
			dragMove: (pos, ev) => {
				pos = pos.transform(toLocal)
				if (isSquare(ev) && direction.x * direction.y != 0) {
					pos = onDiagonal(pos, opposite)
				}
				const shift = pos.sub(start).mul(new SVG.Point(Math.abs(direction.x), Math.abs(direction.y)).div(2))
				this.moveBox({
					size: {
						x: direction.x ? Math.abs(pos.x - opposite.x) : before.size.x,
						y: direction.y ? Math.abs(pos.y - opposite.y) : before.size.y,
					},
					position: plain(new SVG.Point(before.position).add(shift.rotate(before.rotation))),
				})
			},
			dragEnd: () => true,
		})
		return handle
	}

	public placeMove(pos: SVG.Point, ev?: Event): void {
		if (!this.placePoint) {
			return
		}
		const end = isSquare(ev) ? onDiagonal(pos, this.placePoint) : pos
		const { x, y } = end.sub(this.placePoint)
		this.moveBox({
			position: plain(this.placePoint.add(end).div(2)),
			size: { x: Math.abs(x), y: Math.abs(y) },
		})
	}

	public placeStep(pos: SVG.Point, ev?: Event): boolean {
		if (this.finishedPlacing) {
			return true
		}
		if (!this.placePoint) {
			this.placePoint = pos
			this.moveBox({ position: plain(pos), size: { x: 0, y: 0 } })
			this.show()
			return false
		}
		this.placeMove(pos, ev)
		return true
	}

	public placeFinish(): void {
		if (this.finishedPlacing) {
			return
		}
		if (!this.placePoint) {
			// e.g. Enter before the first click: it has no place
			MainController.instance.removeComponent(this)
			return
		}
		this.finishedPlacing = true
		this.update()
		this.show()
	}

	public remove(): void {
		SnapDragHandler.snapDrag(this, false, this.dragElement)
		this.visualization.remove()
		this.draggable(false)
		this.viewSelected(false)
		this.resizable(false)
		this.selectionElement?.remove()
	}
}
