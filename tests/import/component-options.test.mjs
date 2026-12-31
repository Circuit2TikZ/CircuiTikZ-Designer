/** Options of components that the panel offers, as they are written in the manual */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { drawNode } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
const { LIBRARY } = await import(`${src}generated/ctikz/library.ts`)
const { pinsOf } = await import(`${src}scripts/ctikz/library.ts`)

const imported = (code) => {
	const { components, diagnostics } = transformTikz(code)
	assert.deepEqual(diagnostics, [], code)
	return components[0].options
}
const path = (options) => imported(`\\draw (0,0) to[${options}] (2,0);`)
const node = (options) => imported(`\\node[${options}] at (0,0) {};`)
const component = (id) => LIBRARY.find((c) => c.id === id)

test("the windings of transformer sources", () => {
	assert.deepEqual(path("oosourcetrans, prim=zig, sec=xdelta"), { prim: "zig", sec: "xdelta" })
	assert.deepEqual(path("ooosource, prim=eyw, sec=zig, tert=delta"), { prim: "eyw", sec: "zig", tert: "delta" })
	assert.deepEqual(path("oosourceatrans, oo upper winding, upper=wye"), { "oo upper winding": 0.7, "upper": "wye" })
	const pins = pinsOf(component("oosourcetrans"), ["oo upper winding=0.7"])
	assert.ok(["primup", "secdown", "uppertop"].every((pin) => pins.includes(pin)))
	assert.ok(!pinsOf(component("oosourcetrans"), []).includes("uppertop"))
})

test("the back gate of FDSOI transistors", () => {
	assert.deepEqual(node("nfet, fdsoi"), { fdsoi: true })
	assert.deepEqual(node("nmos, bulk, fdsoidot"), { bulk: true, fdsoidot: true })
	const ops = (...options) => JSON.stringify(drawNode("nmos", options, null).ops)
	assert.notEqual(ops("bulk", "fdsoi"), ops("bulk"))
	assert.notEqual(ops("bulk", "fdsoidot"), ops("bulk", "fdsoi"))
	// as in LaTeX: nothing without the bulk
	assert.equal(ops("fdsoi"), ops())
})

test("`nobase` and `nogate` are the same", () => {
	assert.deepEqual(node("hemt, nobase"), { nogate: true })
	assert.deepEqual(node("njfet, nogate"), { nogate: true })
	assert.deepEqual(node("npn, nobase"), { nobase: true })
	assert.deepEqual(node("npn, nogate"), { nobase: true })
})

test("blocks, contacts and the pins of flip-flops", () => {
	assert.deepEqual(path("bandpass, >, dashed"), { ">": true, "dashed": true })
	assert.deepEqual(node("splitter, circuitikz/>"), { ">": true })
	assert.deepEqual(path("cute open switch, bipoles/cuteswitch/shape=circ"), { "bipoles/cuteswitch/shape": "circ" })
	assert.deepEqual(node("flipflop D, external pins width=0"), { "multipoles/external pins width": 0 })
})
