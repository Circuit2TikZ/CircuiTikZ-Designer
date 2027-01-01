import * as SVG from "@svgdotjs/svg.js"
import {
	ButtonGridProperty,
	CircuitComponent,
	componentViews,
	currentEditor,
	PropertyCategories,
	SectionHeaderProperty,
	SnappingInfo,
} from "../internal"
import { ungroup } from "../commands/group"
import type { Group } from "../model/kinds/group"
import { rectRectIntersection } from "../utils/selectionHelper"

export class GroupComponent extends CircuitComponent {
	public data: Group

	public get groupedComponents(): CircuitComponent[] {
		return componentViews.getAll(this.data.members.map(({ id }) => id))
	}

	constructor() {
		super()
		this.displayName = "Group"
		this.snappingPoints = []

		this.properties.add(PropertyCategories.ordering, new SectionHeaderProperty("Grouping"))
		let grouping = new ButtonGridProperty(
			1,
			[["Ungroup", ""]],
			[() => currentEditor.step(() => ungroup(currentEditor, this.data.id))],
			undefined,
			undefined,
			"ordering:ungroup"
		)
		this.properties.add(PropertyCategories.ordering, grouping)
	}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		return rectRectIntersection(this._bbox, selectionRectangle)
	}

	public getSnappingInfo(): SnappingInfo {
		return { additionalSnappingPoints: [], trackedSnappingPoints: this.snappingPoints }
	}
	/** Its members are draggable, and move the whole group */
	public makeDraggable(): void {}
	public resizable(resize: boolean): void {
		// Not all components are resizable, so this is not implemented here
	}
	protected recalculateResizePoints(): void {
		//No resizing for now
	}
	/** Its members show their own data */
	public show(data: Group): void {
		this.data = data
		this.update()
	}
	public update(): void {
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
	/** Its members are already created, see createComponent.ts */
	public load(data: Group): void {
		this.data = data
		this.finishLoading()
		this.update()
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

	public updateTheme() {
		// not needed
	}
}
