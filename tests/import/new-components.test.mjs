/** The tube with several anodes, the three-pins jumper and the inversion marks */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { LIBRARY } = await import(`${src}generated/ctikz/library.ts`)
const { pinsOf } = await import(`${src}scripts/ctikz/library.ts`)
const { tikzOption } = await import(`${src}scripts/ctikz/optionSwitches.ts`)
const { parseOption } = await import(`${src}scripts/save/legacyOptions.ts`)

const imported = (code) => {
	const { components, diagnostics } = transformTikz(code)
	assert.deepEqual(diagnostics, [], code)
	return components[0]
}
const component = (id) => LIBRARY.find((c) => c.id === id)

test("the connections of the three-pins jumper keep their two characters", () => {
	const { options } = component("three-pins jumper").choices.find((choice) => choice.displayName === "Connections")
	assert.equal(options.length, 11)
	for (const { name } of options) {
		const [key, value] = parseOption(name)
		assert.equal(tikzOption(key, value, false), name)
		const { options } = imported(`\\draw (0,0) to[three-pins jumper, ${name}] (3,0);`)
		assert.deepEqual(options, { [key]: value })
	}
})

test("the pins of the tube with several anodes", () => {
	const tube = component("matube")
	const anodes = (n) => Array.from({ length: n }, (_, i) => `anode ${i + 1}`)
	assert.deepEqual(pinsOf(tube, []), [...anodes(3), "cathode", "control"])
	assert.deepEqual(pinsOf(tube, ["nogrid", "nixieanode"], { "tubes/anodes": 10 }), [...anodes(10), "nixie a"])
	const { options } = imported(
		"\\node[matube, nogrid, nixieanode, anodedot, circuitikz/tubes/anodes=10, circuitikz/tubes/width=3.6] at (0,0) {};"
	)
	assert.deepEqual(options, {
		"nogrid": true,
		"nixieanode": true,
		"anodedot": true,
		"tubes/anodes": 10,
		"tubes/width": 3.6,
	})
})

test("the inversion marks have their default anchor on the left", () => {
	for (const id of ["wedgeinv", "circleinv"]) {
		const { position } = imported(`\\node[${id}] at (1,1) {};`)
		const base = transformTikz(`\\node[${id}] (N) at (1,1) {};\\draw (N.base) -- (3,3);`).components[1].points[0]
		assert.ok(Math.hypot(base.x - position.x, base.y - position.y) < 1e-6, id)
	}
})

test("what is mirrored before it is turned turns the other way round, as in TikZ", () => {
	const { scale, rotation } = imported("\\node[nmos, rotate=30, xscale=-1] at (0,0) {};")
	assert.deepEqual([scale, rotation], [{ x: -1, y: 1 }, 30])
	assert.equal(imported("\\node[nmos, xscale=-1, rotate=30] at (0,0) {};").rotation, -30)
	assert.equal(imported("\\node[nmos, yscale=-1, rotate=30] at (0,0) {};").rotation, -30)
	assert.equal(imported("\\node[nmos, xscale=-1, yscale=-1, rotate=30] at (0,0) {};").rotation, 210)
})
