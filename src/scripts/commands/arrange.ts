// Moving, turning, mirroring, aligning and distributing components

import type { Editor } from "../editor/editor.ts"
import type { Component, ComponentId } from "../model/component.ts"
import { middleOfBox, sizeOfBox } from "../model/geometry/points.ts"
import type { AnyComponent } from "../model/kinds/components.ts"
import { flipped, movedBy, movedTo, positionOf, rotatedBy, type SingleComponent } from "../model/kinds/moving.ts"
import type { Box } from "../model/measure.ts"
import { rotated, sub, type Vector } from "../model/values.ts"

type Ids = readonly ComponentId[]

export function moveBy({ document }: Editor, ids: Ids, delta: Vector) {
	document.batch(() => ids.forEach((id) => change(document, id, (component) => movedBy(component, delta))))
}

/** @param position where the middle of the component is then, or its anchor if it is a node */
export function moveTo(editor: Editor, id: ComponentId, position: Vector) {
	const { document } = editor
	if (document.get(id).members) {
		moveBy(editor, [id], sub(position, placeOf(editor, id)))
	} else {
		change(document, id, (component) => movedTo(component, position))
	}
}

/** Turns each component counterclockwise where it is */
export function rotateInPlace(editor: Editor, ids: Ids, degrees: number) {
	editor.document.batch(() => ids.forEach((id) => rotateOne(editor, id, degrees, placeOf(editor, id))))
}

function rotateOne(editor: Editor, id: ComponentId, degrees: number, middle: Vector) {
	const { members } = editor.document.get(id)
	if (!members) {
		change(editor.document, id, (component) => rotatedBy(component, degrees))
		return
	}
	// moved last: until the batch ends, the canvas measures groups where they were before
	for (const member of members) {
		const place = placeOf(editor, member.id)
		rotateOne(editor, member.id, degrees, place)
		// not `moveTo`: the middle of a polygon isn't where it was when it is turned
		moveBy(editor, [member.id], sub(rotated(place, degrees, middle), place))
	}
}

/**
 * Mirrors each component where it is
 *
 * @param horizontal whether at a horizontal line, otherwise at a vertical one
 */
export function flipInPlace(editor: Editor, ids: Ids, horizontal: boolean) {
	editor.document.batch(() => ids.forEach((id) => flipOne(editor, id, horizontal, placeOf(editor, id))))
}

function flipOne(editor: Editor, id: ComponentId, horizontal: boolean, middle: Vector) {
	const { members } = editor.document.get(id)
	if (!members) {
		change(editor.document, id, (component) => flipped(component, horizontal))
		return
	}
	for (const member of members) {
		const place = placeOf(editor, member.id)
		flipOne(editor, member.id, horizontal, place)
		moveBy(editor, [member.id], acrossLine(sub(place, middle), horizontal))
	}
}

/** From a point to its mirror image, if the line goes through (0,0) */
const acrossLine = ({ x, y }: Vector, horizontal: boolean): Vector =>
	horizontal ? { x: 0, y: -2 * y } : { x: -2 * x, y: 0 }

/** Turns the components counterclockwise around their common middle */
export function rotate(editor: Editor, ids: Ids, degrees: number) {
	if (ids.length === 0) return
	const middle = middleOfBox(boundsOf(editor, ids))
	rotateInPlace(editor, ids, degrees)
	editor.document.batch(() => ids.forEach((id) => moveTo(editor, id, rotated(placeOf(editor, id), degrees, middle))))
}

/** Mirrors the components at a line through their common middle */
export function flip(editor: Editor, ids: Ids, horizontal: boolean) {
	if (ids.length === 0) return
	const middle = middleOfBox(boundsOf(editor, ids))
	editor.document.batch(() => {
		for (const id of ids) {
			const place = placeOf(editor, id)
			flipOne(editor, id, horizontal, place)
			moveBy(editor, [id], acrossLine(sub(place, middle), horizontal))
		}
	})
}

type Axis = "x" | "y"
/** The left or upper side, the middle, or the right or lower side */
export type Side = "start" | "middle" | "end"

const along = (axis: Axis, distance: number): Vector => (axis === "x" ? { x: distance, y: 0 } : { x: 0, y: distance })

/** Of the part of the axis that a box covers */
function pointOfBox(box: Box, side: Side, axis: Axis): number {
	const half = sizeOfBox(box)[axis] / 2
	return middleOfBox(box)[axis] + { start: -half, middle: 0, end: half }[side]
}

/** Aligns one side of the components with the one of the reference, or of all together if there is no reference */
export function align(editor: Editor, ids: Ids, side: Side, axis: Axis) {
	if (ids.length === 0) return
	const { reference } = editor.selection
	const target = pointOfBox(reference === null ? boundsOf(editor, ids) : boundsOf(editor, [reference]), side, axis)
	editor.document.batch(() => {
		for (const id of ids) {
			moveBy(editor, [id], along(axis, target - pointOfBox(boundsOf(editor, [id]), side, axis)))
		}
	})
}

/**
 * Moves the components so that their middles or the spaces between them have the same distances. The first and the last
 * one stay where they are, or the reference does if there is one.
 */
export function distribute(editor: Editor, ids: Ids, what: "middles" | "spaces", axis: Axis) {
	if (ids.length < 2) return
	const boxes = ids
		.map((id) => ({ id, box: boundsOf(editor, [id]) }))
		.sort((a, b) => middleOfBox(a.box)[axis] - middleOfBox(b.box)[axis])
	const distances = (what === "middles" ? toEvenMiddles : toEvenSpaces)(
		boxes.map(({ box }) => box),
		axis
	)
	const ofReference = distances[boxes.findIndex(({ id }) => id === editor.selection.reference)] ?? 0
	editor.document.batch(() =>
		boxes.forEach(({ id }, i) => moveBy(editor, [id], along(axis, distances[i] - ofReference)))
	)
}

/** How far each box has to move */
function toEvenMiddles(boxes: Box[], axis: Axis): number[] {
	const middles = boxes.map((box) => middleOfBox(box)[axis])
	const step = (middles.at(-1)! - middles[0]) / (boxes.length - 1)
	return middles.map((middle, i) => (i === 0 || i === boxes.length - 1 ? 0 : middles[0] + step * i - middle))
}

function toEvenSpaces(boxes: Box[], axis: Axis): number[] {
	const sizes = boxes.map((box) => sizeOfBox(box)[axis])
	const free = sizeOfBox(boxes.reduce(around))[axis] - sizes.reduce((sum, size) => sum + size)
	const space = Math.max(0, free) / (boxes.length - 1)
	let end = boxes[0].max[axis]
	return boxes.map((box, i) => {
		if (i === 0) return 0
		end += space + sizes[i]
		return end - box.max[axis]
	})
}

const around = (a: Box, b: Box): Box => ({
	min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y) },
	max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y) },
})

export const boundsOf = ({ measure }: Editor, ids: Ids): Box => ids.map((id) => measure.bounds(id)).reduce(around)

/** The point that a component is turned around: the middle of its box for a group */
function placeOf({ document, measure }: Editor, id: ComponentId): Vector {
	const component = document.get(id)
	return component.members ? middleOfBox(measure.bounds(id)) : positionOf(single(component))
}

const single = (component: Component) => component as AnyComponent as SingleComponent

/** Changes a component, or each one in a group */
function change(
	document: Editor["document"],
	id: ComponentId,
	values: (component: SingleComponent) => Partial<SingleComponent>
) {
	const component = document.get(id)
	if (component.members) {
		component.members.forEach((member) => change(document, member.id, values))
	} else {
		document.update(id, values(single(component)))
	}
}
