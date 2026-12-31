/** The seven segment display: CircuiTikZ's short ways to write it, and its segments */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { tikzOption } = await import(`${src}scripts/ctikz/optionSwitches.ts`)
const { effectiveParams } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
const { toHex, toXcolor } = await import(`${src}scripts/ctikz/color.ts`)

const importNode = (options) => transformTikz(`\\node[${options}] at (0,0) {};`)
const display = (value, dot, box, key = "value") => ({
	[`seven seg/${key}`]: value,
	"seven seg/dot": dot,
	"seven seg/box": box,
})
/** The bits that are drawn for saved options */
const bits = (options) => {
	const written = Object.entries(options).map(([key, value]) => tikzOption(key, value, true))
	return String(effectiveParams("node", "bare7seg", written)["seven seg/bits"])
}

test("the short ways to write a display", () => {
	for (const [code, options, drawn] of [
		["seven segment val=A dot off box on", display("A", "off", "on"), "1110111"],
		["seven segment val=11 dot empty box on", display("B", "empty", "on"), "0011111"],
		["seven segment val=- dot none box off", display("-", "none", "off"), "0000001"],
		["seven segment val={1 dot on box off}", display(1, "on", "off"), "0110000"],
		["seven segment bits=1001001 dot empty box on", display(1001001, "empty", "on", "bits"), "1001001"],
		// the zeros at the start count
		["seven segment bits=0011101 dot none box off", display("0011101", "none", "off", "bits"), "0011101"],
		["bare7seg, circuitikz/seven seg/bits=0000000", { "seven seg/bits": "0000000" }, "0000000"],
	]) {
		const { components, diagnostics } = importNode(code)
		assert.deepEqual(diagnostics, [], code)
		assert.equal(components[0].id, "bare7seg", code)
		assert.deepEqual(components[0].options, options, code)
		assert.equal(bits(components[0].options), drawn, code)
	}
	const wrong = importNode("seven segment val=X dot off box on")
	assert.equal(wrong.components[0].id, "bare7seg")
	assert.equal(wrong.diagnostics.length, 1)
})

test("sizes and colors", () => {
	const { components, diagnostics } = importNode(
		"bare7seg, circuitikz/seven seg/width=0.2, circuitikz/seven seg/thickness=2pt, circuitikz/seven seg/box sep=1mm, " +
			"circuitikz/seven seg/color on={rgb,255:red,0;green,128;blue,0}, circuitikz/seven seg/color off=yellow!30"
	)
	assert.deepEqual(diagnostics, [])
	assert.deepEqual(components[0].options, {
		"seven seg/width": 0.2,
		"seven seg/thickness": 2,
		"seven seg/box sep": 2.8453,
		"seven seg/color on": "rgb,255:red,0;green,128;blue,0",
		"seven seg/color off": "yellow!30",
	})
})

test("colors of the panel", () => {
	assert.equal(toHex("yellow!30"), "#ffffb3")
	assert.equal(toHex(toXcolor("#12aBff")), "#12abff")
	for (const unknown of ["mycolor", "red!50!mycolor", "red!x"]) assert.equal(toHex(unknown), undefined, unknown)
})
