import * as SVG from "@svgdotjs/svg.js"
import {
	ButtonGridProperty,
	CircuitComponent,
	ComponentSaveObject,
	componentViews,
	currentEditor,
	PropertyCategories,
	SectionHeaderProperty,
	SelectionController,
	SnappingInfo,
	Undo,
} from "../internal"
import { ungroup } from "../commands/group"
import type { Component } from "../model/component"
import { type Group, groupKind } from "../model/kinds/group"
import { rectRectIntersection } from "../utils/selectionHelper"

export type GroupSaveObject = ComponentSaveObject & {
	components: ComponentSaveObject[]
}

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
			[
				(ev) =>
					Undo.step(() => {
						ungroup(currentEditor, this.data.id)
						SelectionController.instance.showSelection()
					}),
			],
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
	public draggable(drag: boolean): void {
		for (const element of this.groupedComponents) {
			element.draggable(drag)
		}
	}
	public resizable(resize: boolean): void {
		// Not all components are resizable, so this is not implemented here
	}
	protected recalculateResizePoints(): void {
		//No resizing for now
	}
	/** Changes the members. The group updates itself only once, at the end. */
	private changeMembers(change: (member: CircuitComponent) => void) {
		componentViews.withoutGroups(() => this.groupedComponents.forEach(change))
		this.show(currentEditor.document.get(this.data.id) as Group)
	}
	public moveTo(position: SVG.Point): void {
		this.moveRel(position.sub(this.position))
	}
	public moveRel(delta: SVG.Point): void {
		this.changeMembers((member) => member.moveRel(delta))
	}
	public rotate(angleDeg: number): void {
		this.changeMembers((member) => {
			member.moveTo(member.position.rotate(angleDeg, this.position))
			member.rotate(angleDeg)
		})
	}
	public flip(horizontal: boolean): void {
		this.changeMembers((member) => {
			const toOtherSide = member.position
				.sub(this.position)
				.mul(new SVG.Point(horizontal ? 0 : -2, horizontal ? -2 : 0))
			member.moveRel(toOtherSide)
			member.flip(horizontal)
		})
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
	public get unknownFields(): Readonly<Record<string, unknown>> {
		return this.data.unknown
	}
	/** Its members are already created, see createComponent.ts */
	public load(data: Group): void {
		this.data = data
		this.finishLoading()
		this.update()
	}
	public toJson(): GroupSaveObject {
		return {
			...structuredClone(this.unknownFields),
			type: "group",
			components: this.groupedComponents.map((component) => component.toJson()),
		}
	}
	public toTikzString(): string {
		return groupKind.tikz(this.groupedComponents.map((component) => component.toTikzString()))
	}
	public requiredTikzLibraries(): string[] {
		return this.groupedComponents.flatMap((component) => component.requiredTikzLibraries())
	}
	public toSVG(defs: Map<string, SVG.Element>): SVG.Element {
		let group = new SVG.G()
		for (const element of this.groupedComponents) {
			group.add(element.toSVG(defs))
		}
		return group
	}
	public copyForPlacement(): CircuitComponent {
		//not needed
		return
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

/**
 * The names of the components on the canvas, also of the ones in groups
 *
 * @param except leave out the name of this component
 */
export function namesInUse(except?: CircuitComponent): Set<string> {
	const names = new Set<string>()
	const collect = (components: readonly Component[]) => {
		for (const component of components) {
			if ("name" in component && component.name && component.id !== except?.data.id) {
				names.add(component.name as string)
			}
			collect(component.members ?? [])
		}
	}
	collect(currentEditor.document.components)
	return names
}
