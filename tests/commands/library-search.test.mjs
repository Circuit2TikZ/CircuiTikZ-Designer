/** The search of the library: what it finds, and what comes first */

import assert from "node:assert/strict"
import { test } from "node:test"
import { libraryEntries } from "../../src/scripts/commands/libraryEntries.ts"
import { searchLibrary } from "../../src/scripts/commands/librarySearch.ts"
import { readComponent, writeComponent } from "../../src/scripts/model/kinds/components.ts"

const savedOptions = (component) => writeComponent(component).options ?? {}
const names = (text) => searchLibrary(text).map(({ entry }) => entry.name)

test("every entry is found with its name and its ID", () => {
	assert.equal(new Set(libraryEntries.map(({ key }) => key)).size, libraryEntries.length)
	for (const entry of libraryEntries) {
		const [first] = searchLibrary(entry.name)
		// some have the same name
		assert.equal(first?.entry.name, entry.name)
		if (entry.symbol) {
			const found = searchLibrary(entry.symbol.id).map((hit) => hit.entry)
			assert.ok(found.includes(entry), entry.symbol.id)
		}
	}
})

test("hidden components aren't offered, but can be loaded", () => {
	for (const id of ["double bipole", "one bit adder"]) {
		assert.ok(!libraryEntries.some(({ symbol }) => symbol?.id === id), id)
		const component = readComponent({ type: "node", id, position: { x: 0, y: 0 } })
		assert.equal(component.kind, "node", id)
	}
})

test("the best comes first, and other names are found, too", () => {
	const first = {
		"cap": "Capacitor",
		"res": "Resistor (american)",
		"switch": "Switch",
		"opamp": "Operational amplifier",
		"op-amp": "Operational amplifier",
		"GND": "Ground",
		"mosfet": "NMOS",
		"res eur": "Resistor (european)",
		"american resistor": "Resistor (american)",
		"and": "AND gate (american)",
		"wire": "Wire",
		"text": "Text",
	}
	for (const [text, name] of Object.entries(first)) assert.equal(names(text)[0], name, text)
	// whole words, no scattered letters
	assert.deepEqual(names("nmos"), ["NMOS", "NMOS (depletion)"])
	assert.ok(!names("op amp").includes("NMOS"))
	for (const text of ["", " ", "(", "[", "\\", "*", "zzzzzz", "nmos zzzzzz"]) assert.deepEqual(names(text), [], text)
})

test("a small typo is only accepted if nothing else is found", () => {
	for (const text of ["resitor", "ressistor", "rasistor", "reisstor"])
		assert.equal(names(text)[0], "Resistor (american)", text)
	assert.ok(!names("diode").includes("Dynode"))
	assert.deepEqual(names("nmso"), names("nmos"))
	assert.deepEqual(names("nms"), [])
})

test("an option that is found is switched on in the new component", () => {
	const [hit] = searchLibrary("nmos body")
	assert.equal(hit.option.label, "bodydiode")
	assert.deepEqual(savedOptions(hit.entry.create(hit.option.name)), { bodydiode: true })
	assert.deepEqual(savedOptions(hit.entry.create()), {})
	// every option of every component. One that is the default already isn't saved.
	for (const { symbol, create } of libraryEntries) {
		if (!symbol) continue
		for (const { name } of [...symbol.options, ...symbol.choices.flatMap(({ options }) => options)]) {
			const component = create(name)
			assert.equal(component.symbol, symbol.id)
			assert.deepEqual(component.options.other, {}, `${symbol.id}: ${name}`)
		}
	}
})
