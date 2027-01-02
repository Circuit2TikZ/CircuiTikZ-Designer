/**
 * Components of all kinds in src/scripts/model/kinds/components.ts, and the ones with any number of points
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { LIBRARY } from "../../src/generated/ctikz/library.ts"
import { drawPathSymbol } from "../../src/scripts/ctikz/nodeDrawing.ts"
import { isKnownDefault } from "../../src/scripts/ctikz/optionSwitches.ts"
import { boxOf } from "../../src/scripts/model/geometry/points.ts"
import { flip, movePoint, rotateBy } from "../../src/scripts/model/geometry/segmentPath.ts"
import { readComponent, writeComponent } from "../../src/scripts/model/kinds/components.ts"
import { groupKind } from "../../src/scripts/model/kinds/group.ts"
import { unknownKind } from "../../src/scripts/model/kinds/unknown.ts"
import { wireKind } from "../../src/scripts/model/kinds/wire.ts"

const points = [
	{ x: 0, y: 0 },
	{ x: 100, y: 50 },
	{ x: 200, y: 0 },
]
const wire = { type: "wire", points, directions: ["-|", "--"] }
const polygon = { type: "polygon", points }
const ellipse = { type: "ellipse", position: { x: 1, y: 2 }, size: { x: 30, y: 40 } }
const unknown = { type: "future", id: "thing", position: { x: 10, y: 20 }, more: { a: [1] } }

const saveAgain = (saved) => writeComponent(readComponent(structuredClone(saved)))

/** Hides what the app writes to the console for components that can't be read */
function quietly(callback) {
	const { error } = console
	console.error = () => {}
	try {
		return callback()
	} finally {
		console.error = error
	}
}

test("saving twice gives the same, and fields of newer versions stay", () => {
	for (const saved of [wire, polygon, ellipse]) {
		const once = saveAgain({ futureField: { a: 1 }, ...saved })
		assert.deepEqual(once.futureField, { a: 1 })
		assert.equal(JSON.stringify(saveAgain(once)), JSON.stringify(once))
	}
})

test("every symbol of the library can be read and saved", () => {
	for (const { type, id } of LIBRARY) {
		const place = type === "path" ? { points: points.slice(0, 2) } : { position: { x: 1, y: 2 } }
		const component = readComponent({ type, id, ...place })
		assert.equal(component.kind, type, id)
		assert.equal(writeComponent(component).id, id)
	}
})

test("groups keep their members, also nested and unknown ones", () => {
	const group = { type: "group", components: [wire, unknown, { type: "group", components: [polygon] }] }
	const component = readComponent(group)
	assert.deepEqual(
		component.members.map(({ kind }) => kind),
		["wire", "unknown", "group"]
	)
	const saved = writeComponent(component)
	assert.deepEqual(saved.components[1], unknown)
	assert.equal(saved.components[2].components[0].type, "polygon")
	assert.equal(groupKind.tikz(["a\nb", "c"]), "\\begin{scope}\n\ta\n\tb\n\tc\n\\end{scope}")
})

test("what can't be read is kept as it is", () => {
	const broken = { type: "wire", points: [{ x: 0, y: 0 }], directions: [] }
	for (const saved of [unknown, broken, { type: "path", id: "no such symbol", points }]) {
		const component = readComponent(saved)
		assert.equal(component.kind, "unknown")
		assert.equal(component.error, null)
		assert.deepEqual(writeComponent(component), saved)
	}
	const withError = quietly(() => readComponent({ type: "group" }))
	assert.equal(withError.kind, "unknown")
	assert.ok(withError.error)
	assert.deepEqual(writeComponent(withError), { type: "group" })
})

test("an unknown component moves with the others", () => {
	const component = readComponent(unknown)
	assert.deepEqual(unknownKind.positionOf(component), { x: 10, y: 20 })
	const moved = { ...component, ...unknownKind.moveBy(component, { x: 1, y: 2 }) }
	assert.deepEqual(writeComponent(moved), { ...unknown, position: { x: 11, y: 22 } })
	assert.deepEqual(unknown.position, { x: 10, y: 20 })
	assert.equal(unknownKind.tikz(component), "% unknown component: thing")
})

test("a wire is a list of segments", () => {
	const component = readComponent(wire)
	assert.deepEqual(
		component.segments.map(({ type }) => type),
		["-|", "--"]
	)
	assert.deepEqual(writeComponent(component).directions, wire.directions)
	assert.match(wireKind.tikz(component), /-\|.*--/)
	assert.deepEqual(movePoint(component, 0, { x: 5, y: 5 }).start, { x: 5, y: 5 })

	// horizontal first becomes vertical first, a flip keeps it
	const types = (path) => path.segments.map(({ type }) => type)
	assert.deepEqual(types(rotateBy(component, 90)), ["|-", "--"])
	assert.deepEqual(types(rotateBy(component, 180)), ["-|", "--"])
	assert.deepEqual(types(flip(component, true)), ["-|", "--"])
})

test("huge numbers can't freeze the app", () => {
	const huge = { type: "node", id: "nmos", position: { x: 1e300, y: 0 } }
	for (const saved of [
		huge,
		{ ...ellipse, size: { x: 1e300, y: 1 } },
		{ ...polygon, points: [...points, { x: 0, y: -1e300 }] },
	]) {
		const component = quietly(() => readComponent(saved))
		assert.match(component.error, /is too large/)
		assert.deepEqual(writeComponent(component), saved)
	}
	// its box is where it can be found, and moving it leaves the position alone
	const component = quietly(() => readComponent(huge))
	assert.deepEqual(unknownKind.positionOf(component), { x: 0, y: 0 })
	assert.deepEqual(unknownKind.moveBy(component, { x: 1, y: 1 }).saved, huge)

	// without a drawing, the app draws the component without its options
	assert(!isKnownDefault("resistors/zigs", 1e9))
	assert(isKnownDefault("resistors/zigs", 5))
	const zigs = (count) =>
		drawPathSymbol("american resistor", [`/tikz/circuitikz/resistors/zigs=${count}`], null, {
			direction: 0,
			mirror: false,
			invert: false,
			scale: 1,
			voltageConvention: "",
		})
	assert.equal(zigs(1e9), null)
	assert(zigs(5))
})

test("a polygon can have very many points", () => {
	const many = Array.from({ length: 300_000 }, (_, i) => ({ x: i % 1000, y: i % 7 }))
	assert.deepEqual(boxOf(many), { min: { x: 0, y: 0 }, max: { x: 999, y: 6 } })
})
