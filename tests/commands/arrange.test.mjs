/** Moving, turning, mirroring, aligning and distributing, also of groups in groups */
import assert from "node:assert/strict"
import { test } from "node:test"
import { align, distribute, flip, moveBy, moveTo, rotate, rotateInPlace } from "../../src/scripts/commands/arrange.ts"
import { group } from "../../src/scripts/commands/group.ts"
import { movementOf, startTurn } from "../../src/scripts/commands/turn.ts"
import { ellipseKind } from "../../src/scripts/model/kinds/ellipse.ts"
import { polygonKind } from "../../src/scripts/model/kinds/polygon.ts"
import { wireKind } from "../../src/scripts/model/kinds/wire.ts"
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

test("a component is turned to an angle around a middle that stays, and back to where it was", () => {
	const { editor, ids } = editorWith([0, 0], [100, 0])
	const before = editor.document.components
	const one = startTurn(editor, [ids[1]])
	one.to(50, false)
	assert.equal(editor.document.get(ids[1]).rotation, 45)
	one.to(50.04, true)
	assert.equal(editor.document.get(ids[1]).rotation, 50)
	assert.deepEqual(round(editor.document.get(ids[1]).position), [100, 0])
	one.to(0, false)
	assert.deepEqual(editor.document.components, before)

	const turn = startTurn(editor, [groupOf(editor, ids)])
	assert.deepEqual(round(turn.middle), [50, 0])
	for (const angle of [15, 30, 60, 90]) turn.to(angle, false)
	const [first, second] = ids.map((id) => editor.document.get(id))
	assert.deepEqual(
		[round(first.position), round(second.position)],
		[
			[50, 50],
			[50, -50],
		]
	)
	assert.deepEqual([first.rotation, second.rotation], [90, 90])
})

test("a wire with corners is only turned by 90°", () => {
	const editor = createEditor()
	const wire = wireKind.read({
		type: "wire",
		points: [
			{ x: 0, y: 0 },
			{ x: 40, y: 20 },
		],
		directions: ["-|"],
	})
	editor.document.add(wire)
	const turn = startTurn(editor, [wire.id])
	turn.to(40, true)
	assert.deepEqual(editor.document.get(wire.id).segments, wire.segments)
	turn.to(50, true)
	const { start, segments } = editor.document.get(wire.id)
	assert.deepEqual([round(start), round(segments[0].to), segments[0].type], [[10, 30], [30, -10], "|-"])
})

test("turning tells the angle, and how far components were moved since then is known", () => {
	const { editor, ids } = editorWith([0, 0], [100, 0])
	const components = () => ids.map((id) => editor.document.get(id))
	assert.equal(startTurn(editor, [ids[0]]).to(50, false), 45)
	// it has an angle of its own, several ones don't
	assert.equal(startTurn(editor, [ids[0]]).to(75, false), 75)
	assert.equal(startTurn(editor, ids).to(-31, false), -30)

	const before = components()
	assert.deepEqual(movementOf(before, before), { x: 0, y: 0 })
	moveBy(editor, ids, { x: 5, y: -7 })
	assert.deepEqual(round(movementOf(before, components())), [5, -7])
	moveBy(editor, [ids[0]], { x: 1, y: 0 })
	assert.equal(movementOf(before, components()), null, "only one was moved")

	// around another point than the middle
	const turn = startTurn(editor, ids, { x: 0, y: 0 })
	assert.deepEqual(turn.middle, { x: 0, y: 0 })
})
