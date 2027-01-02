// Turning a component by any angle, e.g. with its handle on the canvas

import type { Editor } from "../editor/editor.ts"
import type { Component, ComponentId } from "../model/component.ts"
import { middleOfBox } from "../model/geometry/points.ts"
import * as segmentPath from "../model/geometry/segmentPath.ts"
import type { AnyComponent } from "../model/kinds/components.ts"
import { movedBy, positionOf, rotatedBy, type SingleComponent } from "../model/kinds/moving.ts"
import { boundsOf } from "./arrange.ts"
import { isSamePoint, normalizedAngle, rotated, sub, type Vector } from "../model/values.ts"

/** In degrees. Without the steps, the angle is still rounded: it is shown in the panel and in the TikZ code. */
const STEP = 15
const SMALLEST_STEP = 0.1

export interface Turn {
	/** What it is turned around. It stays the same, although the middle of the box of a group moves. */
	readonly middle: Vector
	/** The angle that the component has at the beginning, counterclockwise. 0 if it has none. */
	readonly angle: number
	/**
	 * @param angle the new one. It is rounded to steps, unless it `isFree`.
	 * @returns the angle that the component has then. If it has none, how far it is turned.
	 */
	to(angle: number, isFree: boolean): number
}

/**
 * Null if the components can't be turned. Several ones turn around their common middle. What they are at the beginning
 * is turned each time, so no errors add up.
 *
 * @param pivot turns them around this point instead of their middle
 */
export function startTurn(editor: Editor, ids: readonly ComponentId[], pivot?: Vector | null): Turn | null {
	const { document } = editor
	const components = ids.map((id) => document.get(id) as AnyComponent)
	const parts = components.flatMap(partsOf)
	if (parts.every(({ kind }) => kind === "unknown")) return null
	const only = components.length === 1 ? components[0] : null
	const middle = pivot ?? (only && only.kind !== "group" ? positionOf(only) : middleOfBox(boundsOf(editor, ids)))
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
			return normalizedAngle(angle + degrees)
		},
	}
}

/** How far components were moved together, null if something else has changed what they look like or where they are */
export function movementOf(before: readonly Component[], after: readonly Component[]): Vector | null {
	const [old, now] = [before, after].map((components) => components.flatMap(partsOf).map(placementOf))
	if (old.length === 0 || old.length !== now.length) return null
	const delta = sub(now[0].points[0], old[0].points[0])
	const isMoved = old.every(
		({ points, rotation }, i) =>
			rotation === now[i].rotation &&
			points.length === now[i].points.length &&
			points.every((point, j) => isSamePoint(sub(now[i].points[j], point), delta, 0.01))
	)
	return isMoved ? delta : null
}

function placementOf(part: SingleComponent): { points: readonly Vector[]; rotation: number } {
	const points =
		part.kind === "wire" ? segmentPath.pointsOf(part)
		: "points" in part ? part.points
		: [positionOf(part)]
	return { points, rotation: "rotation" in part ? part.rotation : 0 }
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
