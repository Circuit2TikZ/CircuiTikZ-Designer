/**
 * Undo steps, the selection and the commands that change the order and the groups, all without a browser
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { canGroup, group, removeComponents, ungroup } from "../../src/scripts/commands/group.ts"
import { bringToFront, moveBeside, moveOneStep, sendToBack } from "../../src/scripts/commands/order.ts"
import { ellipseKind } from "../../src/scripts/model/kinds/ellipse.ts"
import { writeCircuit } from "../../src/scripts/save/writeCircuit.ts"
import { createEditor } from "../helpers/editor.mjs"

const ellipse = (name) => ellipseKind.read({ type: "ellipse", name, position: { x: 0, y: 0 }, size: { x: 10, y: 10 } })
const save = (editor) => JSON.stringify(writeCircuit(editor.document))
const names = ({ document }) => document.components.map(({ name }) => name).join("")

/** An editor with the ellipses a, b, c, … as its first circuit */
function editorWith(text) {
	const editor = createEditor()
	const ids = Object.fromEntries(
		[...text].map((name) => {
			const component = ellipse(name)
			editor.document.add(component)
			return [name, component.id]
		})
	)
	editor.history.commit()
	return { editor, ids }
}

test("steps are undone and redone with the selection after the step before", () => {
	const { editor, ids } = editorWith("ab")
	const { document, selection, history } = editor
	const states = [save(editor)]
	assert.equal(history.undo(), false, "the first circuit stays")

	selection.set([ids.a])
	document.update(ids.a, { position: { x: 5, y: 0 } })
	assert.equal(history.commit(), true)
	states.push(save(editor))
	selection.set([ids.b])
	document.updateSettings({ baseFontSize: 12, defaults: { voltage: "american" } })
	history.commit()
	states.push(save(editor))

	history.undo()
	assert.equal(save(editor), states[1])
	assert.deepEqual(selection.ids, [ids.a])
	history.undo()
	assert.equal(save(editor), states[0])
	assert.deepEqual(selection.ids, [])
	history.redo()
	history.redo()
	assert.equal(save(editor), states[2])
	assert.deepEqual(selection.ids, [ids.b])
	assert.equal(history.redo(), false)
})

test("what nobody can see is no step, and redo still works", () => {
	const { editor, ids } = editorWith("a")
	const { document, selection, history } = editor
	document.update(ids.a, { position: { x: 5, y: 0 } })
	history.commit()
	history.undo()

	selection.set([ids.a])
	assert.equal(history.commit(), false, "a selection")
	document.update(ids.a, { position: { x: 1e-9, y: 0 } })
	assert.equal(history.commit(), false, "a difference that isn't saved")
	document.update(ids.a, { position: { x: 7, y: 0 } })
	document.update(ids.a, { position: { x: 0, y: 0 } })
	assert.equal(history.commit(), false, "there and back")
	assert.equal(history.redo(), true)
	assert.deepEqual(document.get(ids.a).position, { x: 5, y: 0 })

	// what is going on isn't in the saved circuit, and undo takes it back, too
	document.update(ids.a, { position: { x: 9, y: 0 } })
	assert.deepEqual(history.circuit.components[0].position, { x: 5, y: 0 })
	history.undo()
	assert.deepEqual(document.get(ids.a).position, { x: 0, y: 0 })
})

test("the drawing order", () => {
	const order = (command, selected, ...rest) => {
		const { editor, ids } = editorWith("abcde")
		command(
			editor.document,
			[...selected].map((name) => ids[name]),
			...rest
		)
		return names(editor)
	}
	assert.equal(order(moveOneStep, "b", 1), "acbde")
	assert.equal(order(moveOneStep, "bc", 1), "adbce")
	assert.equal(order(moveOneStep, "de", 1), "abcde")
	assert.equal(order(moveOneStep, "ce", 1), "abdce")
	assert.equal(order(moveOneStep, "d", -1), "abdce")
	assert.equal(order(moveOneStep, "ac", -1), "acbde")
	assert.equal(order(bringToFront, "db"), "acebd")
	assert.equal(order(sendToBack, "db"), "bdace")
})

test("groups are where their first member was, and their members come back in order", () => {
	const { editor, ids } = editorWith("abcd")
	const before = save(editor)
	group(editor, [ids.d, ids.b])
	const [, created] = editor.document.components
	assert.deepEqual(editor.selection.ids, [created.id])
	assert.deepEqual(
		created.members.map(({ name }) => name),
		["b", "d"]
	)
	assert.equal(editor.document.components.length, 3)
	editor.history.commit()
	const grouped = save(editor)

	ungroup(editor, [created.id])
	assert.equal(names(editor), "abdc")
	assert.deepEqual(editor.selection.ids, [ids.b, ids.d])
	editor.history.commit()

	editor.history.undo()
	assert.equal(save(editor), grouped)
	assert.deepEqual(editor.selection.ids, [created.id])
	editor.history.undo()
	assert.equal(save(editor), before)
})

test("only what is there is selected, and the reference is one of it", () => {
	const { editor, ids } = editorWith("abc")
	const { document, selection } = editor
	selection.set([ids.c, ids.a])
	assert.deepEqual(selection.ids, [ids.a, ids.c], "in drawing order")
	selection.setReference(ids.b)
	assert.equal(selection.reference, null)
	selection.setReference(ids.c)
	document.remove(ids.a)
	assert.deepEqual(selection.ids, [ids.c])
	assert.equal(selection.reference, ids.c)
	document.remove(ids.c)
	assert.equal(selection.size, 0)
	assert.equal(selection.reference, null)
})

test("a plan tells what an action would select, without selecting it", () => {
	const { editor, ids } = editorWith("abc")
	const { selection } = editor
	let calls = 0
	selection.subscribePlan(() => calls++)
	selection.set([ids.a, ids.b])
	assert.deepEqual([...selection.plan("add", [ids.c])], [ids.a, ids.b, ids.c])
	assert.deepEqual([...selection.plan("remove", [ids.b])], [ids.a])
	assert.deepEqual([...selection.plan("replace", [ids.c])], [ids.c])
	selection.plan("replace", [ids.c])
	assert.equal(calls, 3, "only if it is another one")
	assert.deepEqual(selection.ids, [ids.a, ids.b])
	selection.endPlan()
	assert.equal(selection.planned, null)
})

test("components in a group can be selected, moved in the order, grouped and deleted", () => {
	const { editor, ids } = editorWith("abcd")
	const { document, selection } = editor
	group(editor, [ids.b, ids.c, ids.d])
	const outer = selection.ids[0]
	const members = () => document.get(outer).members.map(({ name }) => name ?? "group")

	selection.set([ids.c])
	assert.deepEqual(selection.ids, [ids.c])
	selection.add([outer])
	assert.deepEqual(selection.ids, [outer], "a group is selected with everything in it")
	selection.add([ids.b])
	assert.deepEqual(selection.ids, [ids.b], "instead of the group")

	bringToFront(document, [ids.b])
	assert.deepEqual(members(), ["c", "d", "b"], "it stays in its group")
	moveBeside(document, ids.c, ids.b, 1)
	assert.deepEqual(members(), ["d", "b", "c"])
	moveBeside(document, ids.c, ids.b, -1)
	assert.deepEqual(members(), ["d", "c", "b"])
	moveBeside(document, ids.a, ids.b, 1)
	assert.equal(document.parentOf(ids.a), null, "not into the group")

	assert.equal(canGroup(editor, [ids.a, ids.b]), false, "they aren't in the same group")
	group(editor, [ids.b, ids.c])
	const inner = selection.ids[0]
	assert.deepEqual(members(), ["d", "group"])
	removeComponents(editor, [ids.b, ids.c])
	assert.equal(document.has(inner), false, "nothing is left in it")
	assert.deepEqual(members(), ["d"])
})
