import * as SVG from "@svgdotjs/svg.js"
import type { Group } from "../../model/kinds/group"
import type { Canvas } from "../canvas"
import { rectRectIntersection } from "../selectionHelper"
import type { SnappingInfo } from "../snapping/snapPoint"
import { ComponentView } from "./componentView"

/** A group on the canvas. Its members have their own views, whose elements are in the one of the group. */
export class GroupView extends ComponentView<Group> {
	public get groupedComponents(): ComponentView[] {
		return this.canvas.views.getAll(this.data.members.map(({ id }) => id))
	}

	constructor(canvas: Canvas, data: Group) {
		super(canvas, data)
		this.snappingPoints = []
	}

	public get corners() {
		return this.groupedComponents.flatMap(({ corners }) => corners)
	}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		return rectRectIntersection(this._bbox, selectionRectangle)
	}

	public getSnappingInfo(): SnappingInfo {
		return { additionalSnappingPoints: [], trackedSnappingPoints: this.snappingPoints }
	}
	/** Its members are draggable, and move the whole group */
	public makeDraggable(): void {}
	protected recalculateResizePoints(): void {
		//No resizing for now
	}
	/** Its members show their own data */
	protected redraw(): void {
		const members = this.groupedComponents
		if (members.length === 0) {
			// while it is created or taken apart
			return
		}
		this._bbox = members.map(({ bbox }) => bbox).reduce((box, other) => box.merge(other))
		this.position = new SVG.Point(this._bbox.cx, this._bbox.cy)
		this.snappingPoints = members.flatMap((member) => member.snappingPoints)
		this.recalculateSelectionVisuals()
	}
	protected recalculateSelectionVisuals(): void {
		if (this.selectionElement) {
			let box = this.bbox

			this.selectionElement.size(box.w, box.h)
			this.selectionElement.center(this.position.x, this.position.y)
		}
	}
	public toSVG(defs: Map<string, SVG.Element>): SVG.Element {
		let group = new SVG.G()
		for (const element of this.groupedComponents) {
			group.add(element.toSVG(defs))
		}
		return group
	}
	/** Its members are removed on their own, see componentViews.ts */
	public remove(): void {
		this.viewSelected(false)
		this.selectionElement?.remove()
		this.visualization.remove()
	}
	public placeMove(pos: SVG.Point, ev?: Event): void {
		//not needed
		return
	}
	public placeStep(pos: SVG.Point, ev?: Event): boolean {
		//not needed
		return
	}
	public placeFinish(): void {
		//not needed
		return
	}
}
