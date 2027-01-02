/**
 * The document: random actions are undone and redone, the circuit has to be the same as a full copy made at each step.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { createId, withNewIds } from "../../src/scripts/model/component.ts"
import { reverseAll } from "../../src/scripts/state/changes.ts"
import { CircuitDocument } from "../../src/scripts/state/circuitDocument.ts"

/** Fails the test if something is changed in place */
function freeze(value) {
	if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
		Object.freeze(value)
		Object.values(value).forEach(freeze)
	}
	return value
}

const component = (fields = {}) => freeze({ id: createId(), kind: "test", unknown: {}, x: 0, ...fields })
const group = (...members) => component({ kind: "group", members })
const copy = (document) => JSON.stringify([document.components, document.settings])
const ids = (components) => components.map(({ id }) => id)

/** The same numbers in each run, so that a failure can be repeated */
function createRandom(seed) {
	return (limit) => {
		seed = (seed * 48271) % 2147483647
		return seed % limit
	}
}

/** All components, groups before their members */
const all = (components) => components.flatMap((item) => [item, ...all(item.members ?? [])])

function randomAction(document, random) {
	const components = all(document.components)
	const pick = (list) => list[random(list.length)]
	const places = [{ id: null, members: document.components }, ...components.filter(({ members }) => members)]
	const anyPlace = (without) => {
		const allowed = places.filter(
			({ id }) => without === undefined || !all([without]).some((item) => item.id === id)
		)
		const { id: parent, members } = pick(allowed)
		const count = members.filter((member) => member !== without).length
		return { parent, index: random(count + 1) }
	}
	const action = random(components.length > 12 ? 9 : 7)
	if (components.length === 0 || action === 0) {
		document.add(component(), anyPlace())
	} else if (action === 1) {
		document.add(group(component(), component()), anyPlace())
	} else if (action === 2) {
		const moved = pick(components)
		document.move(moved.id, anyPlace(moved))
	} else if (action === 3) {
		document.updateSettings(freeze({ defaults: { "resistors/scale": random(3) } }))
	} else if (action < 7) {
		document.update(pick(components).id, freeze({ x: random(5), label: { value: String(random(2)) } }))
	} else {
		document.remove(pick(components).id)
	}
}

test("random steps can be undone and redone", () => {
	for (let seed = 1; seed <= 200; seed++) {
		const random = createRandom(seed)
		const document = new CircuitDocument()
		const copies = [copy(document)]
		const steps = []
		for (let i = 0; i < 25; i++) {
			for (let actions = random(4); actions >= 0; actions--) randomAction(document, random)
			steps.push(freeze(document.takeChanges()))
			copies.push(copy(document))
		}
		for (let i = steps.length - 1; i >= 0; i--) {
			document.replay(reverseAll(steps[i]))
			assert.equal(copy(document), copies[i], `seed ${seed}: undo of step ${i}`)
		}
		steps.forEach((step, i) => {
			document.replay(step)
			assert.equal(copy(document), copies[i + 1], `seed ${seed}: redo of step ${i}`)
		})
		assert.deepEqual(document.takeChanges(), [], "undo and redo aren't recorded")
		for (const item of all(document.components)) {
			assert.equal(document.get(item.id), item, "the components are found by their ID")
			const { parent, index } = document.placeOf(item.id)
			const siblings = parent === null ? document.components : document.get(parent).members
			assert.equal(siblings[index], item)
		}
	}
})

test("a drag is one change, and none if it ends where it started", () => {
	const document = new CircuitDocument()
	const dragged = component({ position: { x: 0, y: 0 } })
	document.add(dragged)
	document.takeChanges()
	for (let x = 1; x <= 100; x++) document.update(dragged.id, { position: { x, y: 0 } })
	assert.deepEqual(document.takeChanges(), [
		{ type: "update", id: dragged.id, field: "position", before: { x: 0, y: 0 }, after: { x: 100, y: 0 } },
	])
	document.update(dragged.id, { position: { x: 5, y: 0 } })
	document.update(dragged.id, { position: { x: 100, y: 0 } })
	assert.deepEqual(document.takeChanges(), [])
})

test("only the changed component and the groups around it are new objects", () => {
	const document = new CircuitDocument()
	const [inner, sibling, other] = [component(), component(), component()]
	const around = group(inner, sibling)
	document.add(around)
	document.add(other)
	document.update(inner.id, { x: 7 })
	const [newAround, sameOther] = document.components
	assert.notEqual(newAround, around)
	assert.equal(newAround.members[0].x, 7)
	assert.equal(newAround.members[1], sibling)
	assert.equal(sameOther, other)
	assert.equal(inner.x, 0)
})

test("components keep their ID in and out of a group, copies get new ones", () => {
	const document = new CircuitDocument()
	const [a, b] = [component(), component()]
	document.add(a)
	document.add(b)
	const around = group()
	document.add(around, { parent: null, index: 0 })
	document.move(a.id, { parent: around.id, index: 0 })
	document.move(b.id, { parent: around.id, index: 1 })
	assert.deepEqual(ids(document.components), [around.id])
	assert.deepEqual(ids(document.get(around.id).members), [a.id, b.id])
	assert.throws(() => document.move(around.id, { parent: around.id, index: 0 }))

	const pasted = withNewIds(document.get(around.id))
	document.add(pasted)
	assert.equal(new Set(ids(all(document.components))).size, 6)
	assert.throws(() => document.add(a))
	assert.throws(() => document.add(component(), { parent: a.id, index: 0 }))
	assert.equal(document.components.length, 2)
})

test("listeners hear of a batch once, and nothing if nothing changed", () => {
	const document = new CircuitDocument()
	const calls = []
	const unsubscribe = document.subscribe((changes) => calls.push(changes.map(({ type }) => type)))
	const added = component()
	document.batch(() => {
		document.add(added)
		document.update(added.id, { x: 1 })
	})
	document.update(added.id, { x: 1 })
	document.replay([])
	assert.deepEqual(calls, [["add", "update"]])
	unsubscribe()
	document.remove(added.id)
	assert.equal(calls.length, 1)
})
