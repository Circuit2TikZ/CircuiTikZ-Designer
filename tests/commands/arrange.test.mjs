/** Moving, turning, mirroring, aligning and distributing, also of groups in groups */
import assert from "node:assert/strict"
import { test } from "node:test"
import { align, distribute, flip, moveBy, moveTo, rotate, rotateInPlace } from "../../src/scripts/commands/arrange.ts"
import { group } from "../../src/scripts/commands/group.ts"
import { ellipseKind } from "../../src/scripts/model/kinds/ellipse.ts"
import { polygonKind } from "../../src/scripts/model/kinds/polygon.ts"
import { createEditor } from "../helpers/editor.mjs"

const round = ({ x, y }) => [Math.round(x * 1000) / 1000 + 0, Math.round(y * 1000) / 1000 + 0]

/** An editor with one ellipse per box: x, y, width, height */
function editorWith(...boxes) {
	const editor = createEditor()
	const ids = boxes.map(([x, y, width = 10, height = 10]) => {
		const component = ellipseKind.read({ type: "ellipse", position: { x, y }, size: { x: width, y: height } })
		editor.document.add(component)
		return component.id
	})
	const places = () => ids.map((id) => round(editor.document.get(id).position))
	return { editor, ids, places }
}

/** Puts components into a group and returns its ID */
function groupOf(editor, ids) {
	group(editor, ids)
	return editor.document.parentOf(ids[0])
}

test("components are moved, turned and mirrored around their common middle", () => {
	const { editor, ids, places } = editorWith([0, 0], [100, 0])
	moveBy(editor, ids, { x: 1, y: 2 })
	assert.deepEqual(places(), [
		[1, 2],
		[101, 2],
	])
	moveTo(editor, ids[1], { x: 101, y: 42 })
	flip(editor, ids, false)
	assert.deepEqual(places(), [
		[101, 2],
		[1, 42],
	])
	flip(editor, ids, true)
	assert.deepEqual(places(), [
		[101, 42],
		[1, 2],
	])
	rotate(editor, ids, 90)
	rotate(editor, ids, -90)
	assert.deepEqual(places(), [
		[101, 42],
		[1, 2],
	])
})

test("the members of groups in groups turn around the middle of the outer one", () => {
	const { editor, ids, places } = editorWith([0, 0], [20, 0], [100, 0])
	const inner = groupOf(editor, [ids[0], ids[1]])
	const outer = groupOf(editor, [inner, ids[2]])
	// around (50, 0), counterclockwise with y downwards
	rotateInPlace(editor, [outer], 90)
	assert.deepEqual(places(), [
		[50, 50],
		[50, 30],
		[50, -50],
	])
	rotateInPlace(editor, [outer], 270)
	assert.deepEqual(places(), [
		[0, 0],
		[20, 0],
		[100, 0],
	])
	moveTo(editor, outer, { x: 50, y: 7 })
	assert.deepEqual(places(), [
		[0, 7],
		[20, 7],
		[100, 7],
	])
})

test("a group keeps its shape when it is turned, also with a polygon", () => {
	const { editor, ids } = editorWith([0, 0])
	const corners = [
		{ x: 20, y: 0 },
		{ x: 60, y: 10 },
		{ x: 30, y: 50 },
	]
	const polygon = polygonKind.read({ type: "polygon", points: corners })
	editor.document.add(polygon)
	const outer = groupOf(editor, [ids[0], polygon.id])
	const distances = () => {
		const middle = editor.document.get(ids[0]).position
		const { points } = editor.document.get(polygon.id)
		return points.map(({ x, y }) => Math.hypot(x - middle.x, y - middle.y).toFixed(6))
	}
	const before = distances()
	rotateInPlace(editor, [outer], 45)
	assert.deepEqual(distances(), before)
})

test("components are aligned and distributed, also relative to the reference", () => {
	const { editor, ids, places } = editorWith([0, 0, 10], [30, 5, 20], [100, 10, 40])
	align(editor, ids, "start", "x")
	assert.deepEqual(
		places().map(([x]) => x),
		[0, 5, 15]
	)
	editor.selection.set(ids)
	editor.selection.setReference(ids[2])
	align(editor, ids, "middle", "y")
	assert.deepEqual(
		places().map(([, y]) => y),
		[10, 10, 10]
	)

	// the free space of 55 is split in two
	for (const [what, middle] of [
		["middles", 50],
		["spaces", 42.5],
	]) {
		const other = editorWith([0, 0, 10], [30, 5, 20], [100, 10, 40])
		distribute(other.editor, other.ids, what, "x")
		assert.deepEqual(
			other.places().map(([x]) => x),
			[0, middle, 100],
			what
		)
	}
})
