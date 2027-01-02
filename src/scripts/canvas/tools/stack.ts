import type { ComponentId } from "../../model/component"
import type { Canvas } from "../canvas"
import type { ComponentView } from "../views/componentView"
import { isTouch } from "../keys"
import type { DragTarget } from "./dragTargets"

/** In px on the screen */
interface ScreenPoint {
	readonly x: number
	readonly y: number
	readonly isTouch: boolean
}

/** A click this far away is still at the same place, in px. Fingers are less precise. */
const SAME_PLACE = { mouse: 4, touch: 20 }
/** How far around a finger components count as under it. Browsers also look for the nearest one. */
const FINGER_RADIUS = 8

export function screenPointOf(event: MouseEvent | TouchEvent): ScreenPoint {
	// after a touch, the finger is only in `changedTouches`
	const { clientX, clientY } = isTouch(event) ? (event.touches[0] ?? event.changedTouches[0]) : event
	return { x: clientX, y: clientY, isTouch: isTouch(event) }
}

/** The component itself, or the outermost group it is in */
export function outermost(component: ComponentView): ComponentView {
	while (component.parentGroup) component = component.parentGroup
	return component
}

/**
 * Components on top of each other. Clicks at the same place select one after the other, from the top to the bottom. One
 * that was selected like that can also be dragged there, without moving the ones above it.
 */
export class Stack {
	private last: {
		readonly point: ScreenPoint
		readonly selected: ComponentId
		/** All that were there */
		readonly ids: ReadonlySet<ComponentId>
	} | null = null

	constructor(private readonly canvas: Canvas) {}

	/** What a click selects. @param pressed what the browser says is there */
	public next(point: ScreenPoint, pressed: ComponentView): ComponentView {
		const top = outermost(pressed)
		const under = new Set([top, ...this.targetsAt(point).map(({ component }) => outermost(component))])
		// always in the same order, also if a finger is somewhere else each time
		const stack = this.canvas.views.all.filter((component) => under.has(component)).reverse()

		const current = this.isAgain(point) ? stack.findIndex(({ data }) => data.id === this.last.selected) : -1
		const selected = current < 0 ? top : stack[(current + 1) % stack.length]
		this.last = { point, selected: selected.data.id, ids: new Set(stack.map(({ data }) => data.id)) }
		return selected
	}

	/** What is dragged there: the one that was selected with clicks, although another one of the stack is above it */
	public draggedAt(point: ScreenPoint, target: DragTarget): DragTarget {
		if (target.handle || !this.isCurrent || !this.last.ids.has(outermost(target.component).data.id)) return target
		return (
			this.targetsAt(point).find(({ component }) => outermost(component).data.id === this.last.selected) ?? target
		)
	}

	/** Whether nothing else was selected since the last click */
	public get isCurrent(): boolean {
		const { selection } = this.canvas.editor
		return this.last !== null && selection.size === 1 && selection.has(this.last.selected)
	}

	private isAgain({ x, y, isTouch }: ScreenPoint): boolean {
		if (!this.isCurrent) return false
		const { point } = this.last
		return Math.hypot(x - point.x, y - point.y) <= (isTouch ? SAME_PLACE.touch : SAME_PLACE.mouse)
	}

	/** The components under the mouse or a finger, from the top to the bottom. Not the handles. */
	private targetsAt({ x, y, isTouch }: ScreenPoint): DragTarget[] {
		const offsets = isTouch ? [0, -FINGER_RADIUS, FINGER_RADIUS] : [0]
		const targets = new Set<DragTarget>()
		for (const dx of offsets) {
			for (const dy of offsets) {
				for (const element of document.elementsFromPoint(x + dx, y + dy)) {
					const target = this.canvas.targets.at(element)
					if (target && !target.handle) targets.add(target)
				}
			}
		}
		return [...targets]
	}
}
