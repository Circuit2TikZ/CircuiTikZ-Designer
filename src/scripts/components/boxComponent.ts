import * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	defaultStroke,
	MainController,
	SelectionController,
	SnapPoint,
	type SnappingInfo,
} from "../internal"
import type { Component } from "../model/component"
import { CENTER, closestDirection, type Direction, DIRECTIONS } from "../model/directions"
import type { WithFill } from "../model/features/fill"
import type { LabelPlace, WithNodeLabel } from "../model/features/nodeLabel"
import { drawnStroke, type WithStroke } from "../model/features/stroke"
import { type NodePlace, rotateBy } from "../model/geometry/nodePlace"
import type { WithSize } from "../model/geometry/size"
import type { Matrix, Vector } from "../model/values"
import { dragTargets, type Handle } from "../tools/dragTargets"
import { resizeSVG, selectedBoxWidth } from "../utils/selectionHelper"
import { ModelComponent } from "./modelComponent"
import { NodeLabelElement } from "./nodeLabelElement"

/** The directions which have a point at the edge */
const edges = DIRECTIONS.filter((direction) => direction !== CENTER)

/** The point on one of the two diagonals through `start` that is closest to a point: the box becomes a square */
export function onDiagonal(pos: SVG.Point, start: SVG.Point): SVG.Point {
	const { x, y } = pos.sub(start)
	return x * y < 0 ?
			new SVG.Point(pos.x - pos.y, pos.y - pos.x).add(start.x + start.y).div(2)
		:	new SVG.Point(start.x - start.y, start.y - start.x).add(pos.x + pos.y).div(2)
}

export const isSquare = (ev?: Event) => Boolean(ev && (ev as MouseEvent | TouchEvent).ctrlKey)
export const plain = ({ x, y }: SVG.Point) => ({ x, y })

type Shape = Component & NodePlace & WithSize & WithFill & WithStroke & WithNodeLabel

interface ShapeLayout {
	matrix: Matrix
	/** The radius is the one of the rounded corners */
	body: { size: Vector; radius?: number }
	label: LabelPlace | null
}

/** A point of the box that other components snap to, in the directions of the anchors */
export type BoxPoint = Pick<Direction, "name" | "direction">

/** What the shapes have in common: how they are drawn, placed, moved, turned and resized */
export abstract class BoxComponent<C extends Shape, Layout extends ShapeLayout> extends ModelComponent<C> {
	declare public componentVisualization: SVG.Rect | SVG.Ellipse
	declare protected dragElement: SVG.Rect | SVG.Ellipse
	protected layout: Layout
	private readonly label: NodeLabelElement
	/** The first corner while it is placed */
	private placePoint: SVG.Point | null = null
	private handles = new Map<Direction, SVG.Element>()

	/**
	 * @param data a new component
	 * @param createShape creates an element with its shape
	 * @param points what others snap to
	 */
	constructor(
		data: C,
		createShape: (canvas: SVG.Container) => SVG.Rect | SVG.Ellipse,
		private readonly points: BoxPoint[]
	) {
		super()
		this.data = data
		this.layout = this.createLayout()
		this.label = new NodeLabelElement(this.visualization)
		this.snappingPoints = []
		const { canvas } = CanvasController.instance
		canvas.add(this.visualization)
		this.componentVisualization = createShape(canvas)
		this.componentVisualization.hide()
		this.dragElement = createShape(canvas)
		this.dragElement.attr({ fill: "transparent", stroke: "none" })
		this.visualization.add(this.componentVisualization)
		this.visualization.add(this.dragElement)
	}

	protected abstract createLayout(): Layout

	/** Draws what only this shape has */
	protected drawMore(): void {}

	protected redraw(): void {
		const { size, fill, stroke } = this.data
		this.layout = this.createLayout()
		const matrix = this.getTransformMatrix()
		const { body, label } = this.layout

		this.dragElement
			.size(size.x, size.y)
			.center(size.x / 2, size.y / 2)
			.transform(matrix)
		this.componentVisualization
			.size(body.size.x, body.size.y)
			.center(size.x / 2, size.y / 2)
			.transform(matrix)
		if (body.radius !== undefined) {
			this.componentVisualization.attr({ rx: body.radius || null, ry: body.radius || null })
		}
		this.componentVisualization.stroke({ color: stroke.color ?? defaultStroke, ...drawnStroke(this.data) })
		this.componentVisualization.fill({ color: fill.color ?? "none", opacity: fill.opacity })
		this.label.show(this.data, label)
		this.drawMore()
		this.updateBox()
	}

	public getTransformMatrix(): SVG.Matrix {
		return new SVG.Matrix(this.layout.matrix)
	}

	/** Shows the component after it got its first size */
	private reveal(): void {
		this.componentVisualization.show()
	}

	public load(data: C): void {
		super.load(data)
		this.reveal()
	}

	/** Colors are CSS variables, which change with the theme */
	public updateTheme(): void {}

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

	/** The parts that depend on the position and the size */
	private updateBox() {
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
			this.snappingPoints = this.points.map(({ name }) => new SnapPoint(this, name, half))
		}
		this.snappingPoints.forEach((point, i) => {
			point.updateRelPosition(half.mul(new SVG.Point(this.points[i].direction)).add(half))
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
			const point = half.add(half.mul(new SVG.Point(direction))).transform(matrix)
			handle.center(point.x, point.y)
			handle.node.style.cursor = closestDirection(new SVG.Point(direction).transform(turn)).pointer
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
				dragTargets.remove(handle)
				handle.remove()
			}
			this.handles.clear()
		}
	}

	private createHandle(edge: Direction): SVG.Element {
		const direction = new SVG.Point(edge.direction)
		const handle = resizeSVG()
		// Calculated in the coordinates of the box at the start of the drag: there, it isn't turned
		let before: NodePlace & WithSize
		let toLocal: SVG.Matrix
		let start: SVG.Point
		let opposite: SVG.Point
		const dragHandle: Handle = {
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
		}
		dragTargets.add({ element: handle, component: this, handle: dragHandle })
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
			this.reveal()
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
		this.reveal()
	}

	public remove(): void {
		dragTargets.remove(this.dragElement)
		this.visualization.remove()
		this.viewSelected(false)
		this.resizable(false)
		this.selectionElement?.remove()
	}
}
