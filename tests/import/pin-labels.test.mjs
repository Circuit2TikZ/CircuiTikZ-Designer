/** The labels of flip-flop pins: TikZ export and import, saving, pins, and how the user's texts are drawn */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { drawNode, effectiveParams } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
const { pinLabel, pinLabelOptions, pinTextAsFormula, pinTextProblem, savedPinLabels, takePinLabel } = await import(
	`${src}scripts/ctikz/pinLabels.ts`
)
const { pinsOf } = await import(`${src}scripts/ctikz/library.ts`)
const { findText, setTypesetter, transformPath } = await import(`${src}scripts/ctikz/texts.ts`)
const { LIBRARY } = await import(`${src}generated/ctikz/library.ts`)

const component = (id) => LIBRARY.find((c) => c.id === id)
const pins = (id, ...options) => pinsOf(component(id), options, effectiveParams("node", id, options)).sort()

test("labels come back from the TikZ import as they are exported", () => {
	for (const labels of [
		{ "pin 1": { text: "A" }, "pin 2": { text: "", clock: true }, "up": { negated: true, clock: false } },
		{ "pin 4": { text: "\\ctikztextnot{Q}" }, "pin 6": { text: "$Q_1$, [x=1]" }, "down": { text: "a b" } },
		// texts that look like something else
		{ "pin 1": { text: "1" }, "pin 2": { text: "true" }, "pin 3": { text: "\\{x\\}" }, "pin 5": { text: "0.50" } },
	]) {
		const code = `\\node[${["flipflop D", ...pinLabelOptions(labels)].join(", ")}] at (0, 0){};`
		const { components, diagnostics } = transformTikz(code)
		assert.deepEqual(diagnostics, [], code)
		const options = { ...components[0].options }
		const read = Object.fromEntries(Object.keys(labels).map((pin) => [pin, takePinLabel(pin, options)]))
		assert.deepEqual(read, labels, code)
		assert.deepEqual(options, {}, "nothing else is imported")

		const params = effectiveParams("node", "flipflop D", pinLabelOptions(labels))
		for (const [pin, label] of Object.entries(labels)) {
			const drawn = pinLabel(pin, params)
			for (const [part, value] of Object.entries(label)) assert.equal(drawn[part], value, `${code} ${pin}`)
		}
	}
	assert.deepEqual(pinLabelOptions({ "pin 1": {} }), [])
})

test("what can't be used as a label stays in the options", () => {
	const options = { "multipoles/flipflop/t1": "{", "multipoles/flipflop/c1": "x", "other": 1 }
	const before = { ...options }
	assert.deepEqual(takePinLabel("pin 1", options), {})
	assert.deepEqual(options, before)
})

test("the pins with a label are offered", () => {
	assert.deepEqual(pins("flipflop"), [])
	assert.deepEqual(pins("flipflop", "flipflop def={t2=A, c3=1, nu=1}"), ["pin 2", "pin 3", "up"])
	// as before there were labels
	for (const id of ["latch", "flipflop SR", "flipflop D", "flipflop T", "flipflop JK"]) {
		assert.deepEqual(pins(id), component(id).pins, id)
		assert.deepEqual(pins(id, "add async SR"), ["down", ...component(id).pins, "up"], id)
	}
	assert.deepEqual(pins("flipflop SR", "flipflop def={t1={}, t5=X}"), ["pin 3", "pin 4", "pin 5", "pin 6"])
})

test("texts that would stop LaTeX are refused", () => {
	for (const text of [
		"",
		"CLK",
		"$Q_1$",
		"a\\_b",
		"50 \\%",
		"\\ctikztextnot{Q}",
		"\\textbf{A} $\\alpha$",
		"\\{a\\}",
		"\\$5",
	])
		assert.equal(pinTextProblem(text), "", text)
	for (const text of ["$Q", "{", "}{", "Q_1", "x^2", "\\alpha", "\\overline{Q}", "50 %", "#1", "a&b", "a\\"])
		assert.notEqual(pinTextProblem(text), "", text)
})

test("how a text is written for MathJax", () => {
	assert.equal(pinTextAsFormula("CLK"), "\\text{CLK}")
	assert.equal(pinTextAsFormula("A $x_1$"), "\\text{A }{x_1}")
	assert.equal(pinTextAsFormula("\\ctikztextnot{EN}"), "\\overline{\\text{EN}}")
	assert.equal(pinTextAsFormula("a\\_b"), "\\text{a}\\_ \\text{b}")
})

test("the user's texts have the same space around them as CircuiTikZ's", () => {
	const around = (text) => `\\small \\space ${text}\\vrule width 0pt height 1em depth 0.4em\\relax \\space `
	const node = () => drawNode("flipflop", ["flipflop def={t1=XYZ}"], null)
	assert.equal(findText({}, around("XYZ")), undefined)
	assert.equal(node(), null)
	const asked = []
	setTypesetter((text, fontSize) => {
		asked.push([text, fontSize])
		// the size of the "Q" in the table
		return { w: 7.1944, h: 6, d: 1, path: "M0 0L1 1Z" }
	})
	try {
		const text = findText({}, around("XYZ"))
		assert.deepEqual(asked, [["XYZ", 9]])
		assert.ok(Math.abs(text.w - 13.36102) < 0.001)
		assert.deepEqual([text.h, text.d.toFixed(3)], [9.24994, "3.700"])
		assert.equal(text.path, "M3.083 0L4.083 1Z")
		assert.ok(node())
	} finally {
		setTypesetter(undefined)
	}
})

test("paths are written with M, L, C, Q and Z", () => {
	assert.equal(transformPath("M1 2H5V6L0 0Z", [1, 0, 0, 1, 0, 0]), "M1 2L5 2L5 6L0 0Z")
	assert.equal(transformPath("M0 0Q1 1 2 0T4 0", [2, 0, 0, -1, 1, 0]), "M1 0Q3 -1 5 0Q7 1 9 0")
	assert.equal(transformPath("M0-1 2 3T4 5", [1, 0, 0, 1, 0, 0]), "M0 -1L2 3Q2 3 4 5")
	assert.throws(() => transformPath("M0 0A1 1 0 0 0 1 1", [1, 0, 0, 1, 0, 0]))
})

test("how labels are saved", () => {
	assert.deepEqual(savedPinLabels({ "pin 1": { text: "A", clock: true }, "up": { negated: false } }), {
		"multipoles/flipflop/t1": "A",
		"multipoles/flipflop/c1": 1,
		"multipoles/flipflop/nu": 0,
	})
})
