/** Dragging labels, voltages and currents: a handle changes the same value as its field in the panel */
import assert from "node:assert/strict"
import { test } from "node:test"
import { annotationHandles } from "../../src/scripts/commands/annotationHandles.ts"
import { Editor } from "../../src/scripts/editor/editor.ts"
import { readComponent } from "../../src/scripts/model/kinds/components.ts"

const editor = new Editor({ label: () => ({ w: 20, h: 7, d: 0 }), bounds: () => null })
const middle = ({ points }) => ({
	x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
	y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
})
const handlesOf = (component) => new Map(annotationHandles(editor, component).map((handle) => [handle.id, handle]))

/** Drags a handle to where it is with other data, and returns the new component */
function dragTo(component, id, target, isFree = true) {
	const handle = handlesOf(component).get(id)
	const [from, to] = [middle(handle), middle(handlesOf(target).get(id))]
	return { ...component, ...handle.moved({ x: to.x - from.x, y: to.y - from.y }, isFree) }
}

const resistor = (fields, end = { x: 200, y: 0 }) =>
	readComponent({ type: "path", id: "european resistor", points: [{ x: 0, y: 0 }, end], ...fields })

test("each handle of a path component sets its own value", () => {
	const all = { label: { value: "a" }, voltage: { label: "u", style: "european" }, current: { label: "i" } }
	for (const end of [
		{ x: 200, y: 0 },
		{ x: 0, y: -200 },
		{ x: -150, y: 90 },
	]) {
		const start = resistor(all, end)
		for (const [id, part, field, value] of [
			["voltage", "voltage", "shift", 1.5],
			["voltage bump", "voltage", "bump", 3],
			["voltage start", "voltage", "dist", 0.2],
			["voltage end", "voltage", "dist", 0.8],
			["current", "current", "dist", 0.75],
		]) {
			const target = resistor({ ...all, [part]: { ...all[part], [field]: value } }, end)
			const moved = dragTo(start, id, target)
			assert.ok(Math.abs(moved[part][field] - value) < 0.002, `${id}: ${moved[part][field]}`)
			assert.deepEqual({ ...moved, [part]: start[part] }, start, id)
		}
		const moved = dragTo(start, "label", resistor({ ...all, label: { value: "a", distance: "0.5cm" } }, end))
		assert.ok(Math.abs(moved.label.distance.value - 0.5) < 0.01, `${moved.label.distance.value}`)
	}
})

test("a value stays in its limits and on the steps of the slider", () => {
	const current = handlesOf(resistor({ current: { label: "i" } })).get("current")
	assert.equal(current.moved({ x: 1000, y: 0 }, true).current.dist, 1)
	assert.equal(current.moved({ x: -1000, y: 0 }, false).current.dist, 0)
	const { dist } = current.moved({ x: 7, y: 3 }, false).current
	assert.equal(dist, Math.round(dist * 10) / 10)
})

test("there is only a handle for what is shown and can be moved", () => {
	const ids = (component) => [...handlesOf(component).keys()]
	assert.deepEqual(ids(resistor({})), [])
	// american voltages have no arrow that could bump
	const american = resistor({ voltage: { label: "u", style: "american" } })
	assert.deepEqual(ids(american), ["voltage", "voltage start", "voltage end"])
})

test("the label of a node goes to the direction that is closest", () => {
	for (const fields of [
		{ type: "rect", size: { x: 100, y: 60 } },
		{ type: "node", id: "npn" },
	]) {
		const at = (label) => readComponent({ ...fields, position: { x: 0, y: 0 }, label: { value: "a", ...label } })
		const start = at({ position: "north" })
		for (const position of ["north", "east", "southwest"]) {
			const target = at({ position, distance: "0.6cm" })
			const moved = dragTo(start, "label", target)
			// the text of a transistor is in the east by default
			if (moved.label.position !== "default") assert.equal(moved.label.position, position)
			const [a, b] = [moved, target].map((component) => middle(handlesOf(component).get("label")))
			assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.5, position)
		}
		// e.g. of an imported label. On the other side, it would be on top of the component.
		const anchored = at({ position: "east", anchor: "west" })
		const left = dragTo(anchored, "label", at({ position: "west", distance: "0.6cm" })).label
		assert.deepEqual([left.position, left.anchor], ["west", "default"])
		const further = dragTo(anchored, "label", at({ position: "east", distance: "0.6cm" })).label
		assert.equal(further.anchor, "west", "it stays in the same direction")
		const handle = handlesOf(start).get("label")
		assert.deepEqual(handle.moved({ x: 0, y: 0 }, false).label, start.label, "it stays without a move")
	}
})
