import type * as SVG from "@svgdotjs/svg.js"
import type { ComponentView } from "../views/componentView"

/** What dragging a handle does. Without one, the component is moved. */
export interface Handle {
	/** It sets no point, e.g. an angle: it isn't snapped to the grid and to others, and gets where the mouse is */
	readonly isFree?: boolean
	/** @param mouse where it was pressed */
	dragStart(mouse: SVG.Point): void
	dragMove(position: SVG.Point, event: MouseEvent | TouchEvent): void
	/** Returns whether it is an undo step */
	dragEnd(): boolean
}

export interface DragTarget {
	readonly element: SVG.Element
	readonly component: ComponentView
	readonly handle?: Handle
}

/**
 * Chrome moves the touch of a finger to an element close by, but only to one with a listener. The real ones are on the
 * canvas (pointerInput.ts). Without this, thin components are hard to hit.
 */
const attractFingers = () => {}

/** The elements on the canvas that can be dragged */
export class DragTargets {
	private readonly targets = new WeakMap<Node, DragTarget>()
	/** Called before an element goes away, which could be the one that is dragged */
	public onRemove: (target: DragTarget) => void = () => {}

	public add(target: DragTarget) {
		this.targets.set(target.element.node, target)
		target.element.node.addEventListener("mousedown", attractFingers)
	}

	public remove({ node }: SVG.Element) {
		const target = this.targets.get(node)
		if (target) {
			this.targets.delete(node)
			this.onRemove(target)
		}
	}

	/** The target that an element is in */
	public at(element: Element | null): DragTarget | null {
		for (let node: Node | null = element; node; node = node.parentNode) {
			const target = this.targets.get(node)
			if (target) return target
		}
		return null
	}
}
