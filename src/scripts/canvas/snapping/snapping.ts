import * as SVG from "@svgdotjs/svg.js"
import type { Canvas } from "../canvas"
import type { ComponentView } from "../views/componentView"
import { GroupView } from "../views/groupView"
import { nearestSnap } from "./nearestSnap"
import type { SnapPoint } from "./snapPoint"

/** Snaps what is moved to the grid and to the points of other components, and shows these points */
export class Snapping {
	private fixedSnapPoints: SnapPoint[] = []
	private movingSnapPoints: SnapPoint[] = []
	private additionalSnapPoints: SnapPoint[] = []

	private whereSnap: SVG.Element[] = []

	constructor(private readonly canvas: Canvas) {}

	public recalculateAdditionalSnapPoints() {
		this.additionalSnapPoints.forEach((snapPoint) => snapPoint.recalculate())
	}

	public updateSnapPoints(currentComponent: ComponentView, adjustOnly = false) {
		//reset
		this.fixedSnapPoints.forEach((snapPoint) => snapPoint.show(false))
		this.movingSnapPoints.forEach((snapPoint) => snapPoint.show(false))
		this.additionalSnapPoints.forEach((snapPoint) => snapPoint.show(false))
		this.fixedSnapPoints = []
		this.movingSnapPoints = []
		this.additionalSnapPoints = []

		// Of a group in which something is moved on its own, the members: it would snap to its own points otherwise
		const moved = [currentComponent, ...this.canvas.views.selected]
		const opened = new Set<ComponentView>()
		for (const component of moved) {
			for (let group = component.parentGroup; group; group = group.parentGroup) opened.add(group)
		}
		const open = (component: ComponentView): ComponentView[] =>
			component instanceof GroupView && opened.has(component) ?
				component.groupedComponents.flatMap(open)
			:	[component]
		const all = this.canvas.views.all.flatMap(open)
		// also one that is being placed
		const components = all.includes(currentComponent) ? all : [...all, currentComponent]
		if (currentComponent.isSelected && !adjustOnly) {
			for (const component of components) {
				if (component.isSelected) {
					if (currentComponent === component) {
						let snappingInfo = component.getSnappingInfo()
						this.movingSnapPoints.push(...snappingInfo.trackedSnappingPoints)
						this.additionalSnapPoints.push(...snappingInfo.additionalSnappingPoints)
					} else {
						this.movingSnapPoints.push(...component.snappingPoints)
					}
				} else {
					this.fixedSnapPoints.push(...component.snappingPoints)
				}
			}
		} else {
			for (const component of components) {
				if (component !== currentComponent) {
					this.fixedSnapPoints.push(...component.snappingPoints)
				} else if (!adjustOnly) {
					let snappingInfo = component.getSnappingInfo()
					this.movingSnapPoints.push(...snappingInfo.trackedSnappingPoints)
					this.additionalSnapPoints.push(...snappingInfo.additionalSnappingPoints)
				}
			}
		}

		this.showSnapPoints(this.whereSnap.length > 0)
	}

	/**
	 * show or hide the snap points on the canvas (doesn't show grid points)
	 */
	public showSnapPoints(show = true) {
		if (!show) {
			// also if the points aren't shown: the start of a drag marks where it snaps before anything is moved
			while (this.whereSnap.length > 0) {
				this.whereSnap.pop().remove()
			}
		}
		if (show == this._snapPointsShown) {
			return
		}

		if (show) {
			this.fixedSnapPoints.forEach((snapPoint) => {
				snapPoint.show(true, false)
			})
			this.movingSnapPoints.forEach((snapPoint) => {
				snapPoint.show(true, true)
			})
			this.additionalSnapPoints.forEach((snapPoint) => {
				snapPoint.show(true, true)
			})
		} else {
			this.fixedSnapPoints.forEach((snapPoint) => {
				snapPoint.show(false)
			})
			this.movingSnapPoints.forEach((snapPoint) => {
				snapPoint.show(false)
			})
			this.additionalSnapPoints.forEach((snapPoint) => {
				snapPoint.show(false)
			})
		}
		this._snapPointsShown = show
	}

	private _snapPointsShown = false

	/**
	 * Snap a point to the grid or one of the added snap points.
	 * Calculations done in px since the node snap points are defined in px
	 */
	public snapPoint(pos: SVG.Point, component: ComponentView): SVG.Point {
		const { gridVisible, majorGridSizecm, majorGridSubdivisions } = this.canvas.settings.values
		let gridSpacing: number = new SVG.Number(majorGridSizecm / majorGridSubdivisions, "cm").convertToUnit(
			"px"
		).value

		// take zoom level into account (canvas.screenctm().a): zoomed in means smaller maximum distance
		const maxSnapDistance =
			new SVG.Number(1, "cm").convertToUnit("px").value / this.canvas.svg.node.getScreenCTM().a

		let relSnapPoints = this.movingSnapPoints.map((snapPoint) =>
			snapPoint.relToComponentAnchor().add(snapPoint.componentReference.position).sub(component.position)
		)
		if (this.additionalSnapPoints) {
			relSnapPoints.push(...this.additionalSnapPoints.map((snapPoint) => snapPoint.relToComponentAnchor()))
		}
		if (relSnapPoints.length < 1) {
			relSnapPoints.push(new SVG.Point())
		}
		const movingSnapPoints = relSnapPoints.map((point) => pos.add(point))

		if (!gridVisible) {
			// effectively only snap the origin
			gridSpacing = 1e9
		}

		const snap = nearestSnap(movingSnapPoints, this.fixedSnapPoints, gridSpacing, maxSnapDistance)
		this.positionSnapPoints(snap?.snapPoints ?? [])
		return pos.add(new SVG.Point(snap?.shift))
	}

	private positionSnapPoints(positions: { x: number; y: number }[]) {
		while (positions.length < this.whereSnap.length) {
			this.whereSnap.pop().remove()
		}
		while (positions.length > this.whereSnap.length) {
			this.whereSnap.push(
				this.canvas.marks.circle(4).fill("none").stroke({
					color: "var(--canvas-snapping)",
				})
			)
		}

		for (let index = 0; index < positions.length; index++) {
			const position = positions[index]
			const snap = this.whereSnap[index]
			snap.center(position.x, position.y)
		}
	}
}
