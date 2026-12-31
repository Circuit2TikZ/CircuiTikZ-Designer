/**
 * @module snapController
 */

import * as SVG from "@svgdotjs/svg.js"
import { CanvasController, CircuitComponent, MainController, SnapPoint } from "../internal"
import { nearestSnap } from "./nearestSnap"

export type SnappingInfo = {
	trackedSnappingPoints: SnapPoint[]
	additionalSnappingPoints: SnapPoint[]
}

/**
 * Controller for snapping points, objects, etc. to the grid or other already added components.
 * @class
 */
export class SnapController {
	private static _instance: SnapController
	public static get instance(): SnapController {
		if (!SnapController._instance) {
			SnapController._instance = new SnapController()
		}
		return SnapController._instance
	}

	private fixedSnapPoints: SnapPoint[] = []
	private movingSnapPoints: SnapPoint[] = []
	private additionalSnapPoints: SnapPoint[] = []

	private whereSnap: SVG.Element[] = []

	private constructor() {}

	public recalculateAdditionalSnapPoints() {
		this.additionalSnapPoints.forEach((snapPoint) => snapPoint.recalculate())
	}

	public updateSnapPoints(currentComponent: CircuitComponent, adjustOnly = false) {
		//reset
		this.fixedSnapPoints.forEach((snapPoint) => snapPoint.show(false))
		this.movingSnapPoints.forEach((snapPoint) => snapPoint.show(false))
		this.additionalSnapPoints.forEach((snapPoint) => snapPoint.show(false))
		this.fixedSnapPoints = []
		this.movingSnapPoints = []
		this.additionalSnapPoints = []

		if (currentComponent) {
			if (currentComponent.isSelected && !adjustOnly) {
				for (const component of MainController.instance.circuitComponents) {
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
				for (const component of MainController.instance.circuitComponents) {
					if (component !== currentComponent) {
						this.fixedSnapPoints.push(...component.snappingPoints)
					} else if (!adjustOnly) {
						let snappingInfo = component.getSnappingInfo()
						this.movingSnapPoints.push(...snappingInfo.trackedSnappingPoints)
						this.additionalSnapPoints.push(...snappingInfo.additionalSnappingPoints)
					}
				}
			}
		} else {
			for (const component of MainController.instance.circuitComponents) {
				this.fixedSnapPoints.push(...component.snappingPoints)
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
	public get snapPointsShown(): boolean {
		return this._snapPointsShown
	}

	/**
	 * Snap a point to the grid or one of the added snap points.
	 * Calculations done in px since the node snap points are defined in px
	 */
	public snapPoint(pos: SVG.Point, component: CircuitComponent): SVG.Point {
		const canvasController = CanvasController.instance
		let gridSpacing: number = new SVG.Number(
			canvasController.majorGridSizecm / canvasController.majorGridSubdivisions,
			"cm"
		).convertToUnit("px").value

		// take zoom level into account (canvas.screenctm().a): zoomed in means smaller maximum distance
		const maxSnapDistance =
			new SVG.Number(1, "cm").convertToUnit("px").value / CanvasController.instance.canvas.node.getScreenCTM().a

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

		if (!CanvasController.instance.gridVisible) {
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
				CanvasController.instance.canvas.circle(4).fill("none").stroke({
					color: "var(--bs-yellow)",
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
