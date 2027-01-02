/** The list of commands, and a circuit that is saved, loaded, imported, exported, copied and pasted without a browser */
import assert from "node:assert/strict"
import { test } from "node:test"
import { Clipboard } from "../../src/scripts/commands/clipboard.ts"
import { allCommands, commands, runCommand } from "../../src/scripts/commands/commands.ts"
import { libraryEntry } from "../../src/scripts/commands/libraryEntries.ts"
import { applyImportResult, loadCircuit } from "../../src/scripts/commands/load.ts"
import { Toolbox } from "../../src/scripts/editor/toolbox.ts"
import { DiagnosticsCollector } from "../../src/scripts/import/diagnostics.ts"
import { importFromJSON } from "../../src/scripts/import/jsonImporter.ts"
import { transformTikz } from "../../src/scripts/import/tikzTransformer.ts"
import { writeCircuit } from "../../src/scripts/save/writeCircuit.ts"
import { createEditor } from "../helpers/editor.mjs"

/** What the page would show ends up in `shown` */
function createApp() {
	const shown = {}
	const selectTool = { name: "select" }
	const show = (what) => (content) => (shown[what] = content)
	const app = {
		editor: createEditor(),
		toolbox: new Toolbox(selectTool),
		selectTool,
		eraseTool: { name: "erase" },
		placeTool: { place: show("placing") },
		clipboard: new Clipboard(show("sent")),
		page: { showUsed: show("used"), showSaveFile: show("file"), showTikz: show("code"), warn: show("warning") },
	}
	return { app, shown }
}

const resistor = {
	type: "path",
	id: "american resistor",
	name: "R1",
	label: { value: "R_1" },
	points: [
		{ x: 0, y: 0 },
		{ x: 120, y: 0 },
	],
}
const transistor = { type: "node", id: "nmos", name: "T1", position: { x: 60, y: 60 } }
const circuit = (...components) => ({ version: 2, settings: {}, components })

const importInto = (app, result, removeExisting = false) => {
	const collector = new DiagnosticsCollector("")
	applyImportResult(app, result, { removeExisting, collector })
	return collector.items
}
const saved = ({ editor }) => structuredClone(writeCircuit(editor.document))

test("every shortcut is for one command, apart from the one that deletes or erases", () => {
	const names = new Map()
	for (const { name, shortcuts = [] } of allCommands) {
		for (const shortcut of shortcuts) names.set(shortcut, [...(names.get(shortcut) ?? []), name])
	}
	const shared = [...names].filter(([, users]) => users.length > 1)
	assert.deepEqual(shared, [
		["del", ["Delete", "Erase"]],
		["backspace", ["Delete", "Erase"]],
	])

	const { app, shown } = createApp()
	for (const command of allCommands.filter(({ shortcuts }) => /^(alt\+)?[^+]$/.test(shortcuts?.[0]))) {
		if (command === commands.openLibrary) continue
		shown.placing = null
		runCommand(app, command)
		assert.ok(shown.placing().kind, command.name)
		assert.equal(libraryEntry(shown.used).name, command.name)
	}
})

test("a circuit is loaded, saved, exported and imported again", () => {
	const { app, shown } = createApp()
	loadCircuit(app.editor, circuit(resistor, { type: "group", components: [transistor] }))
	assert.equal(app.editor.history.undo(), false, "loading is no undo step")

	runCommand(app, commands.save)
	const { app: other } = createApp()
	importInto(other, importFromJSON(shown.file))
	assert.deepEqual(saved(other), saved(app))
	assert.equal(other.editor.selection.size, 2)

	runCommand(app, commands.exportTikz)
	assert.match(shown.code, /to\[american resistor.*\n.*\n?.*node\[nmos/s)
	importInto(other, transformTikz(shown.code), true)
	const ids = ({ components }) => components.flatMap((each) => each.components ?? each).map(({ id }) => id)
	assert.deepEqual(ids(saved(other)).sort(), ["american resistor", "nmos"])
	other.editor.history.undo()
	assert.deepEqual(saved(other), saved(app))
})

test("an import next to other components keeps their names, and what it can't read", () => {
	const { app } = createApp()
	loadCircuit(app.editor, circuit(resistor))
	const unknown = { type: "node", id: "from the future", position: { x: 1, y: 2 }, glow: 3 }
	const diagnostics = importInto(app, importFromJSON(JSON.stringify(circuit(resistor, unknown))))
	assert.deepEqual(diagnostics.map(({ code }) => code).sort(), ["component-unknown", "renamed"])
	const [first, second, third] = saved(app).components
	assert.equal(first.name, "R1")
	assert.notEqual(second.name, "R1")
	assert.deepEqual(third, unknown)
})

test("copies have no names and are next to the originals, cutting and pasting are one step each", () => {
	const { app, shown } = createApp()
	const { editor } = app
	loadCircuit(editor, circuit(resistor, transistor))
	assert.equal(runCommand(app, commands.copy), false, "nothing is selected")
	runCommand(app, commands.selectAll)
	runCommand(app, commands.cut)
	assert.equal(saved(app).components.length, 0)
	assert.equal(shown.sent.components.length, 2)

	runCommand(app, commands.paste)
	const [path, node] = saved(app).components
	assert.deepEqual([path.name, node.name], [undefined, undefined])
	assert.deepEqual(path.points[0], { x: 20, y: 20 })
	assert.deepEqual(node.position, { x: 80, y: 80 })
	assert.equal(editor.selection.size, 2)
	runCommand(app, commands.undo)
	runCommand(app, commands.undo)
	assert.equal(saved(app).components[0].name, "R1")

	const { app: otherTab } = createApp()
	otherTab.clipboard.receive(shown.sent)
	runCommand(otherTab, commands.paste)
	assert.equal(saved(otherTab).components.length, 2)
})
