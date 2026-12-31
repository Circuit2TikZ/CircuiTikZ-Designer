/** The numbers of components (pins of a chip, inputs of a gate, …): import, pins and values that can't be drawn */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { documentOptions, drawNode, effectiveParams } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
const { isKnownDefault, numberOptions } = await import(`${src}scripts/ctikz/optionSwitches.ts`)
const { numberOf, pinsOf, presetOptions } = await import(`${src}scripts/ctikz/library.ts`)
const { findText } = await import(`${src}scripts/ctikz/texts.ts`)
const { LIBRARY, PRESETS } = await import(`${src}generated/ctikz/library.ts`)
const { TEXTS } = await import(`${src}generated/ctikz/texts.ts`)

const component = (id) => LIBRARY.find((c) => c.id === id)
const withNumbers = LIBRARY.filter((c) => c.numbers)
const NUM_PINS = "multipoles/dipchip/num pins"

/** The pins of a node with these TikZ options */
const pins = (id, ...options) => pinsOf(component(id), options, effectiveParams("node", id, options))

test("numbers come back from the TikZ import as they are exported", () => {
	assert.ok(withNumbers.length > 20)
	assert.equal(component("muxdemux").numbers.length, 12)
	for (const { id, type, numbers } of withNumbers) {
		assert.equal(type, "node", id)
		const single = numbers.flatMap(({ key, min, max }) => [{ [key]: min }, { [key]: max }])
		const all = Object.fromEntries(numbers.map(({ key, max }) => [key, max]))
		for (const values of [...single, all]) {
			const options = numberOptions(numbers, values, true)
			const code = `\\node[${[id, ...options].join(", ")}] at (0, 0){};`
			const { components, diagnostics } = transformTikz(code)
			assert.deepEqual(components[0].options, values, code)
			assert.deepEqual(diagnostics, [], code)
			assert.ok(drawNode(id, options, null), code)
		}
	}
})

test("the pins of transistors with several collectors and emitters", () => {
	assert.deepEqual(pins("bjtnpn"), ["B", "C", "E", "cbase", "C1", "E1"])
	assert.deepEqual(pins("bjtpnp", "collectors=3", "emitters=2"), [
		...["B", "C", "E", "cbase"],
		...["C1", "C2", "C3", "E1", "E2"],
	])
	const presets = PRESETS.filter(({ id }) => id.startsWith("bjt"))
	assert.equal(presets.length, 2)
	for (const { id, options } of presets) {
		const list = presetOptions(component(id), options)
		const { components, diagnostics } = transformTikz(`\\node[${[id, ...list].join(", ")}] at (0, 0){};`)
		assert.deepEqual(components[0].options, options)
		assert.deepEqual(diagnostics, [])
	}
})

test("how numbers are written", () => {
	const { numbers } = component("muxdemux")
	const values = { "multipoles/muxdemux/NL": 4, "multipoles/muxdemux/Lh": 5, "multipoles/external pins width": 0.3 }
	assert.deepEqual(numberOptions(numbers, values, true), [
		"circuitikz/multipoles/external pins width=0.3",
		"muxdemux def={NL=4, Lh=5}",
	])
	assert.deepEqual(numberOptions(component("dipchip").numbers, { [NUM_PINS]: 12 }, true), ["num pins=12"])
	assert.deepEqual(numberOptions(component("european and port").numbers, { "number inputs": 3 }, true), [
		"number inputs=3",
	])
})

test("other ways to write numbers", () => {
	for (const [code, options, messages = 0] of [
		["dipchip, circuitikz/multipoles/dipchip/num pins=10", { [NUM_PINS]: 10 }],
		["dipchip, /tikz/num pins = 10", { [NUM_PINS]: 10 }],
		["gridnode, circuitikz/blocks/gridnode/gridlines=3", { "blocks/gridnode/gridlines": 3 }],
		[
			"muxdemux, muxdemux def={NL=2,\n square pins=1}, circuitikz/multipoles/muxdemux/w=2",
			{ "multipoles/muxdemux/NL": 2, "multipoles/muxdemux/square pins": 1, "multipoles/muxdemux/w": 2 },
		],
		// what isn't known is reported, the rest is imported
		["muxdemux, muxdemux def={NL=2, nonsense=1}", { "multipoles/muxdemux/NL": 2 }, 1],
		["dipchip, hide numbers, no topmark", { "hide numbers": true, "no topmark": true }],
	]) {
		const { components, diagnostics } = transformTikz(`\\node[${code}] at (0,0) {};`)
		assert.deepEqual(components[0].options, options, code)
		assert.equal(diagnostics.length, messages, code)
	}
})

test("CircuiTikZ's short way to write a rotary switch", () => {
	const rotary = (channels, angle, wiper, arrow) => ({
		"multipoles/rotary/channels": channels,
		"multipoles/rotary/angle": angle,
		"multipoles/rotary/wiper": wiper,
		...(arrow && { "multipoles/rotary/arrow": arrow }),
	})
	for (const [code, options, messages = 0] of [
		["rotary switch", rotary(5, 60, 20)],
		["rotary switch=8 in 120 wiper -40", rotary(8, 120, -40)],
		["rotary switch = {3in 22.5wiper0}", rotary(3, 22.5, 0)],
		["rotary switch -=4 in 60 wiper 20", rotary(4, 60, 20, "none")],
		["rotary switch <-=4 in 60 wiper 20", rotary(4, 60, 20, "ccw")],
		["rotary switch ->=4 in 60 wiper 20", rotary(4, 60, 20, "cw")],
		["rotary switch <->=4 in 60 wiper 20", rotary(4, 60, 20, "both")],
		["rotary switch <->", rotary(5, 60, 20, "both")],
		// what can't be read is reported, the switch is imported
		["rotary switch=4 in 60", undefined, 1],
	]) {
		const { components, diagnostics } = transformTikz(`\\node[${code}] at (0,0) {};`)
		assert.equal(components[0].id, "rotaryswitch", code)
		assert.deepEqual(components[0].options, options, code)
		assert.equal(diagnostics.length, messages, code)
	}
	const { components } = transformTikz(
		"\\node[rotary switch=3 in 90 wiper 0](S) at (0,0) {}; \\draw (S.out 1) -- (5,5);"
	)
	const { x, y } = components.find(({ type }) => type === "wire").points[0]
	const keys = ["channels=3", "angle=90", "wiper=0"].map((option) => `circuitikz/multipoles/rotary/${option}`)
	const expected = drawNode("rotaryswitch", keys, null).anchor("out 1")
	assert.ok(Math.hypot(x - expected.x, y - expected.y) < 0.02, `${x},${y}`)
})

test("the pins follow the numbers", () => {
	const count = (n, name = "pin") => Array.from({ length: n }, (_, i) => `${name} ${i + 1}`)
	assert.deepEqual(pins("dipchip"), count(8))
	assert.deepEqual(pins("dipchip", "num pins=14"), count(14))
	assert.deepEqual(pins("qfpchip", "num pins=20"), count(20))
	assert.deepEqual(pins("muxdemux", "muxdemux def={NL=2, NB=0, NR=3, NT=1}"), [
		...count(2, "lpin"),
		...count(3, "rpin"),
		"tpin 1",
	])
	assert.deepEqual(pins("american nand port"), ["in 1", "in 2", "out"])
	assert.deepEqual(pins("american nand port", "number inputs=4"), [...count(4, "in"), "out"])
	assert.deepEqual(pins("rotaryswitch"), ["in", ...count(5, "out")])
	assert.deepEqual(pins("rotaryswitch", "circuitikz/multipoles/rotary/channels=8"), ["in", ...count(8, "out")])
	// CircuiTikZ draws at least 2, and at most 16 without a rack
	assert.deepEqual(pins("european or port", "number inputs=1"), ["in 1", "in 2", "out"])
	assert.equal(pins("european or port", "number inputs=20").length, 17)
	assert.equal(pins("ieeestd or port", "number inputs=20").length, 42)
	for (const { type, id, numbers } of withNumbers) {
		const options = numberOptions(numbers, Object.fromEntries(numbers.map(({ key, max }) => [key, max])), true)
		const drawing = drawNode(id, options, null)
		for (const pin of pinsOf(component(id), options, drawing.params)) {
			const point = drawing.anchor(pin)
			assert.ok(point && Number.isFinite(point.x) && Number.isFinite(point.y), `${type} ${id}: ${pin}`)
		}
	}
})

test("the number that a 0 stands for", () => {
	const inner = (...options) =>
		numberOf(component("ieeestd or port"), "inner inputs", effectiveParams("node", "ieeestd or port", options))
	assert.equal(inner(), 2)
	assert.equal(inner("number inputs=5"), 5)
	assert.equal(inner("number inputs=5", "inner inputs=3"), 3)
})

test("numbers that can't be drawn", () => {
	for (const value of ["-4", "2.5", "1000000000", "1e9", "abc", ""]) {
		assert.equal(isKnownDefault(NUM_PINS, value), false, value)
		for (const [id, option] of [
			["dipchip", `num pins=${value}`],
			["qfpchip", `num pins=${value}`],
			["muxdemux", `muxdemux def={NB=${value}}`],
			["european and port", `number inputs=${value}`],
			["ieeestd and port", `inner inputs=${value}`],
			["gridnode", `gridlines=${value}`],
			["rotaryswitch", `circuitikz/multipoles/rotary/channels=${value}`],
		]) {
			assert.equal(drawNode(id, [option], null), null, `${id}: ${option}`)
			const { components, diagnostics } = transformTikz(`\\node[${id}, ${option}] at (0,0) {};`)
			assert.equal(components[0].id, id)
			assert.equal(components[0].options, undefined, `${id}: ${option}`)
			assert.equal(diagnostics.length, 1, `${id}: ${option}`)
		}
	}
	// a global default of a broken file is left out
	documentOptions.defaults = `${NUM_PINS}=1000000000, multipoles/dipchip/width=abc`
	try {
		assert.equal(pins("dipchip").length, 8)
		assert.ok(drawNode("dipchip", [], null))
	} finally {
		documentOptions.defaults = ""
	}
})

test("numbers of pins are composed from digits", () => {
	const text = (number) => `\\tiny \\space \\vrule width 0pt height 1em depth 0.4em\\relax ${number}\\space `
	const ten = TEXTS[text(10)]
	const { [text(10)]: _, ...digits } = TEXTS
	assert.equal(findText(digits, text(12)), undefined)
	const [one, two, twelve] = [1, 2, 12].map((n) => findText(TEXTS, text(n)))
	assert.ok(Math.abs(twelve.w - ten.w) < 1e-6)
	assert.ok(twelve.path.startsWith(one.path))
	assert.equal(twelve.path.length > one.path.length + two.path.length / 2, true)
	assert.equal(findText(TEXTS, "no such text 12"), undefined)
})

test("a wire at a pin", () => {
	const wire = (pin) =>
		transformTikz(`\\node[dipchip, num pins=12](C) at (0,0){};\n\\draw (C.${pin}) -- (5,5);`).components.find(
			(c) => c.type === "wire"
		).points[0]
	const drawing = drawNode("dipchip", ["num pins=12"], null)
	for (const pin of ["pin 1", "pin 12"]) {
		const [{ x, y }, expected] = [wire(pin), drawing.anchor(pin)]
		assert.ok(Math.hypot(x - expected.x, y - expected.y) < 0.02, `${pin}: ${x},${y}`)
	}
})
