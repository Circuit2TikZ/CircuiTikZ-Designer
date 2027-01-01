import * as SVG from "@svgdotjs/svg.js"
import {
	ButtonGridProperty,
	CircuitComponent,
	ComponentSaveObject,
	MainController,
	PropertyCategories,
	SectionHeaderProperty,
	SelectionController,
	SelectionMode,
	SnappingInfo,
	Undo,
} from "../internal"
import { type Group, groupKind } from "../model/kinds/group"
import { rectRectIntersection } from "../utils/selectionHelper"

export type GroupSaveObject = ComponentSaveObject & {
	components: ComponentSaveObject[]
}

export class GroupComponent extends CircuitComponent {
	private data: Pick<Group, "unknown"> = { unknown: {} }

	public groupedComponents: CircuitComponent[] = []

	constructor(components: CircuitComponent[]) {
		super()
		MainController.instance.circuitComponents.pop() // add later at specific index instead
		this.displayName = "Group"
		this.snappingPoints = []
		this.groupedComponents.push(...components)
		const idx = this.visualization.parent().index(components[0].visualization)
		this.visualization.parent().add(this.visualization, idx)
		let firstIndex = -1
		for (const component of components) {
			const idx = MainController.instance.circuitComponents.indexOf(component)
			firstIndex = firstIndex < 0 ? idx : firstIndex
			MainController.instance.circuitComponents.splice(idx, 1)
			component.parentGroup = this
			component.viewSelected(false)
			this.visualization.add(component.visualization)
		}

		MainController.instance.circuitComponents.splice(firstIndex, 0, this) // added here

		this.properties.add(PropertyCategories.ordering, new SectionHeaderProperty("Grouping"))
		let grouping = new ButtonGridProperty(
			1,
			[["Ungroup", ""]],
			[(ev) => this.ungroup()],
			undefined,
			undefined,
			"ordering:ungroup"
		)
		this.properties.add(PropertyCategories.ordering, grouping)

		this.update()
		SelectionController.instance.selectComponents([this], SelectionMode.RESET)
		this.snappingPoints = this.groupedComponents.map((component) => component.snappingPoints).flat()
	}

	public static group(circuitComponents: CircuitComponent[]) {
		new GroupComponent(circuitComponents)
		Undo.addState()
	}

	public ungroup() {
		const idx = MainController.instance.circuitComponents.indexOf(this)
		MainController.instance.circuitComponents.splice(idx, 1, ...this.groupedComponents)
		const parent = this.visualization.parent()
		const currentIdx = parent.index(this.visualization)
		for (let index = 0; index < this.groupedComponents.length; index++) {
			const component = this.groupedComponents[index]
			component.parentGroup = null
			parent.add(component.visualization, currentIdx + index)
		}
		SelectionController.instance.selectComponents(this.groupedComponents, SelectionMode.RESET)
		this.groupedComponents = []
		this.remove()
		Undo.addState()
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
	public moveTo(position: SVG.Point): void {
		const rel = position.sub(this.position)
		for (const component of this.groupedComponents) {
			component.moveRel(rel)
		}
		this.update()
	}
	public rotate(angleDeg: number): void {
		for (const element of this.groupedComponents) {
			element.moveTo(element.position.rotate(angleDeg, this.position))
			element.rotate(angleDeg)
		}
		this.update()
	}
	public flip(horizontal: boolean): void {
		for (const element of this.groupedComponents) {
			const moveRel = element.position
				.sub(this.position)
				.mul(new SVG.Point(horizontal ? 0 : -2, horizontal ? -2 : 0))
			element.moveRel(moveRel)
			element.flip(horizontal)
		}
		this.update()
	}
	public redrawText(): void {
		// update() of a group doesn't update its components
		for (const component of this.groupedComponents) {
			component.redrawText()
		}
		this.update()
	}
	public update(): void {
		this._bbox = undefined
		for (const component of this.groupedComponents) {
			if (this._bbox) {
				this._bbox = this._bbox.merge(component.bbox)
			} else {
				this._bbox = component.bbox
			}
		}
		this.position = new SVG.Point(this._bbox.cx, this._bbox.cy)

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
	public remove(): void {
		this.viewSelected(false)
		this.selectionElement?.remove()
		for (const component of this.groupedComponents) {
			component.remove()
		}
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

	public moveRel(delta: SVG.Point): void {
		for (const component of this.groupedComponents) {
			component.moveRel(delta)
		}
		this.update()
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
	const collect = (components: CircuitComponent[]) => {
		for (const component of components) {
			if (component instanceof GroupComponent) {
				collect(component.groupedComponents)
			} else if (component != except && "name" in component) {
				const name = (component.name as { value: string }).value
				if (name) {
					names.add(name)
				}
			}
		}
	}
	collect(MainController.instance.circuitComponents)
	return names
}
