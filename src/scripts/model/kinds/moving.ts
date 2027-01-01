// Moves, turns and mirrors components of all kinds except groups: those need the size of their members, which only the
// editor knows (see commands/arrange.ts)

import * as corners from "../geometry/corners.ts"
import * as nodePlace from "../geometry/nodePlace.ts"
import { boxOf, middleOfBox } from "../geometry/points.ts"
import * as segmentPath from "../geometry/segmentPath.ts"
import * as twoPoints from "../geometry/twoPoints.ts"
import { add, sub, type Vector } from "../values.ts"
import { type AnyComponent, flipSymbol, isLine } from "./components.ts"
import { ellipseKind } from "./ellipse.ts"
import type { Group } from "./group.ts"
import { rectangleKind } from "./rectangle.ts"
import { unknownKind } from "./unknown.ts"

/** Everything but a group */
export type SingleComponent = Exclude<AnyComponent, Group<AnyComponent>>

/** The point it is turned and mirrored around */
export function positionOf(component: SingleComponent): Vector {
	switch (component.kind) {
		case "path":
			return twoPoints.middleOf(component)
		case "wire":
			return middleOfBox(boxOf(segmentPath.pointsOf(component)))
		case "polygon":
			return middleOfBox(boxOf(component.points))
		case "unknown":
			return unknownKind.positionOf(component)
		default:
			return component.position
	}
}

export function movedBy(component: SingleComponent, delta: Vector): Partial<SingleComponent> {
	switch (component.kind) {
		case "path":
			return twoPoints.moveBy(component, delta)
		case "wire":
			return segmentPath.moveBy(component, delta)
		case "polygon":
			return corners.moveBy(component, delta)
		case "unknown":
			return unknownKind.moveBy(component, delta)
		default:
			return { position: add(component.position, delta) }
	}
}

/** @param position where `positionOf` is then. What has only one point is exactly there, e.g. on the grid. */
export const movedTo = (component: SingleComponent, position: Vector): Partial<SingleComponent> =>
	"position" in component ? { position } : movedBy(component, sub(position, positionOf(component)))

/** Counterclockwise. It isn't known how to turn an unknown component, so it stays as it is. */
export function rotatedBy(component: SingleComponent, degrees: number): Partial<SingleComponent> {
	switch (component.kind) {
		case "path":
			return twoPoints.rotateBy(component, degrees)
		case "wire":
			return segmentPath.rotateBy(component, degrees)
		case "polygon":
			return corners.rotateBy(component, degrees)
		case "unknown":
			return {}
		default:
			return nodePlace.rotateBy(component, degrees)
	}
}

/** @param horizontal whether it is mirrored at a horizontal line, otherwise at a vertical one */
export function flipped(component: SingleComponent, horizontal: boolean): Partial<SingleComponent> {
	switch (component.kind) {
		case "path":
			return isLine(component) ? twoPoints.flip(component, horizontal) : flipSymbol(component, horizontal)
		case "node":
			return flipSymbol(component, horizontal)
		case "rect":
			return rectangleKind.flip(component, horizontal)
		case "ellipse":
			return ellipseKind.flip(component, horizontal)
		case "wire":
			return segmentPath.flip(component, horizontal)
		case "polygon":
			return corners.flip(component, horizontal)
		case "unknown":
			return {}
	}
}
