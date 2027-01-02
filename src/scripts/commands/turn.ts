// Turning a component by any angle, e.g. with its handle on the canvas

import type { Editor } from "../editor/editor.ts"
import type { Component, ComponentId } from "../model/component.ts"
import { middleOfBox } from "../model/geometry/points.ts"
import type { AnyComponent } from "../model/kinds/components.ts"
import { movedBy, positionOf, rotatedBy, type SingleComponent } from "../model/kinds/moving.ts"
import { boundsOf } from "./arrange.ts"
import { normalizedAngle, rotated, sub, type Vector } from "../model/values.ts"

/** In degrees. Without the steps, the angle is still rounded: it is shown in the panel and in the TikZ code. */
const STEP = 15
const SMALLEST_STEP = 0.1

export interface Turn {
	/** What it is turned around. It stays the same, although the middle of the box of a group moves. */
	readonly middle: Vector
	/** The angle that the component has at the beginning, counterclockwise. 0 if it has none. */
	readonly angle: number
	/** @param angle the new one. It is rounded to steps, unless it `isFree`. */
	to(angle: number, isFree: boolean): void
}

/**
 * Null if the components can't be turned. Several ones turn around their common middle. What they are at the beginning
 * is turned each time, so no errors add up.
 */
export function startTurn(editor: Editor, ids: readonly ComponentId[]): Turn | null {
	const { document } = editor
	const components = ids.map((id) => document.get(id) as AnyComponent)
	const parts = components.flatMap(partsOf)
	if (parts.every(({ kind }) => kind === "unknown")) return null
	const only = components.length === 1 ? components[0] : null
	const middle = only && only.kind !== "group" ? positionOf(only) : middleOfBox(boundsOf(editor, ids))
	const angle = only ? angleOf(only) : 0
	// a wire with corners is always horizontal and vertical
	const hasCorners = parts.some(
		(part) => part.kind === "wire" && part.segments.some(({ type }: { type: string }) => type !== "--")
	)
	return {
		middle,
		angle,
		to(wanted, isFree) {
			const step = isFree ? SMALLEST_STEP : STEP
			const degrees =
				hasCorners ?
					Math.round((wanted - angle) / 90) * 90
				:	Number((Math.round(wanted / step) * step - angle).toFixed(6))
			document.batch(() => {
				for (const part of parts) document.update(part.id, turned(part, normalizedAngle(degrees), middle))
			})
		},
	}
}

/** The component itself, or everything in a group */
const partsOf = (component: Component): SingleComponent[] =>
	component.members?.flatMap(partsOf) ?? [component as AnyComponent as SingleComponent]

function angleOf(component: AnyComponent): number {
	if ("rotation" in component) return component.rotation
	if (component.kind !== "path") return 0
	const [start, end] = component.points
	return (Math.atan2(start.y - end.y, end.x - start.x) * 180) / Math.PI
}

function turned(part: SingleComponent, degrees: number, middle: Vector): Partial<SingleComponent> {
	const place = positionOf(part)
	const values = rotatedBy(part, degrees)
	const after = { ...part, ...values } as SingleComponent
	const moved = movedBy(after, sub(rotated(place, degrees, middle), place))
	return { ...values, ...moved } as Partial<SingleComponent>
}
