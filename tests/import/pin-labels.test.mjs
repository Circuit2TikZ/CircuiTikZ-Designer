/** The labels of flip-flop and multiplexer pins: TikZ export and import, saving, pins, and how the user's texts are drawn */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { drawNode, effectiveParams } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
const { labelList, pinLabel, pinLabelOptions, pinTitle, savedMuxPins, savedPinLabels, takePinLabel } = await import(
	`${src}scripts/ctikz/pinLabels.ts`
)
const { textAsFormula, textProblem } = await import(`${src}scripts/ctikz/latexText.ts`)
const { pinsOf } = await import(`${src}scripts/ctikz/library.ts`)
const { findText, setTypesetter, transformPath } = await import(`${src}scripts/ctikz/texts.ts`)
const { LIBRARY, PRESETS } = await import(`${src}generated/ctikz/library.ts`)

const component = (id) => LIBRARY.find((c) => c.id === id)
const pins = (id, ...options) => pinsOf(component(id), options, effectiveParams("node", id, options)).sort()

test("labels come back from the TikZ import as they are exported", () => {
	for (const labels of [
		{ "pin 1": { text: "A" }, "pin 2": { text: "", clock: true }, "up": { negated: true, clock: false } },
		{ "pin 4": { text: "\\ctikztextnot{Q}" }, "pin 6": { text: "$Q_1$, [x=1]" }, "down": { text: "a b" } },
		// texts that look like something else
		{ "pin 1": { text: "1" }, "pin 2": { text: "true" }, "pin 3": { text: "\\{x\\}" }, "pin 5": { text: "0.50" } },
	]) {
		const code = `\\node[${["flipflop D", ...pinLabelOptions("flipflop", labels)].join(", ")}] at (0, 0){};`
		const { components, diagnostics } = transformTikz(code)
		assert.deepEqual(diagnostics, [], code)
		const options = { ...components[0].options }
		const read = Object.fromEntries(Object.keys(labels).map((pin) => [pin, takePinLabel("flipflop", pin, options)]))
		assert.deepEqual(read, labels, code)
		assert.deepEqual(options, {}, "nothing else is imported")

		const params = effectiveParams("node", "flipflop D", pinLabelOptions("flipflop", labels))
		for (const [pin, label] of Object.entries(labels)) {
			const drawn = pinLabel("flipflop", pin, params)
			for (const [part, value] of Object.entries(label)) assert.equal(drawn[part], value, `${code} ${pin}`)
		}
	}
	assert.deepEqual(pinLabelOptions("flipflop", { "pin 1": {} }), [])
})

test("what can't be used as a label stays in the options", () => {
	const options = { "multipoles/flipflop/t1": "{", "multipoles/flipflop/c1": "x", "other": 1 }
	const before = { ...options }
	assert.deepEqual(takePinLabel("flipflop", "pin 1", options), {})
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

test("the flip-flops with labels in the library come back from the TikZ import", () => {
	const presets = PRESETS.filter(({ id }) => id === "flipflop")
	assert.equal(presets.length, 2)
	for (const { id, name, options } of presets) {
		const list = labelList("flipflop", options)
		const { components, diagnostics } = transformTikz(`\\node[${[id, ...list].join(", ")}] at (0, 0){};`)
		assert.deepEqual(diagnostics, [], name)
		assert.deepEqual(components[0].options, options, name)
		assert.ok(pins(id, ...list).length >= 5, name)
	}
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
		assert.equal(textProblem(text), "", text)
	for (const text of [
		"$Q",
		"{",
		"}{",
		"Q_1",
		"x^2",
		"\\alpha",
		"\\overline{Q}",
		"50 %",
		"#1",
		"a&b",
		"a\\",
		"50 \\\\%",
	])
		assert.notEqual(textProblem(text), "", text)
})

test("how a text is written for MathJax", () => {
	assert.equal(textAsFormula("CLK"), "\\text{CLK}")
	assert.equal(textAsFormula("A $x_1$"), "\\text{A }{x_1}")
	assert.equal(textAsFormula("\\ctikztextnot{EN}"), "\\overline{\\text{EN}}")
	assert.equal(textAsFormula("a\\_b"), "\\text{a}\\_ \\text{b}")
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
	assert.deepEqual(savedPinLabels("flipflop", { "pin 1": { text: "A", clock: true }, "up": { negated: false } }), {
		"multipoles/flipflop/t1": "A",
		"multipoles/flipflop/c1": 1,
		"multipoles/flipflop/nu": 0,
	})
})

const LABEL = "multipoles/muxdemux/label/"

test("the labels of a multiplexer come back from the TikZ import", () => {
	const labels = {
		"lpin 1": { text: "0.50" },
		"lpin 2": { text: "true", clock: true },
		"rpin 1": { negated: true, clock: false },
		"tpin 12": { text: "$x_1$, y" },
	}
	const [option] = pinLabelOptions("muxdemux", labels)
	assert.equal(option, "muxdemux label={L1=0.50, L2=true, cL2=1, cR1=0, nR1=1, T12={$x_1$, y}}")
	const { components, diagnostics } = transformTikz(`\\node[muxdemux, ${option}] at (0, 0){};`)
	assert.deepEqual(diagnostics, [])
	const options = { ...components[0].options }
	assert.deepEqual(savedMuxPins(options), Object.keys(labels))
	const read = Object.keys(labels).map((pin) => [pin, takePinLabel("muxdemux", pin, options)])
	assert.deepEqual(Object.fromEntries(read), labels)
	assert.deepEqual(options, {}, "nothing else is imported")
	const params = effectiveParams("node", "muxdemux", [option])
	assert.deepEqual(pinLabel("muxdemux", "lpin 2", params), { text: "true", clock: true, negated: false })
})

test("the labels at the other places of a multiplexer are kept", () => {
	const written = "muxdemux label={N=7, LU1=1.0, TR2=x, Wi={a, b}, wiL1=-1, woB3=1}"
	const { components, diagnostics } = transformTikz(`\\node[muxdemux, ${written}] at (0, 0){};`)
	assert.deepEqual(diagnostics, [])
	const { options } = components[0]
	assert.deepEqual(options, {
		[LABEL + "N"]: "7",
		[LABEL + "LU1"]: "1.0",
		[LABEL + "TR2"]: "x",
		[LABEL + "Wi"]: "a, b",
		[LABEL + "wiL1"]: -1,
		[LABEL + "woB3"]: 1,
	})
	assert.deepEqual(savedMuxPins(options), [])
	assert.deepEqual(labelList("muxdemux", options), [written])
	// other components don't have them
	const other = transformTikz("\\node[npn, muxdemux label={L1=a}] at (0, 0){};")
	assert.equal(other.components[0].options, undefined)
	assert.notDeepEqual(other.diagnostics, [])
})

test("a multiplexer keeps all of its pins, with or without labels", () => {
	const count = (...options) => pins("muxdemux", ...options).length
	assert.equal(count(), 12)
	assert.equal(count("muxdemux label={L1=A, L20=x}"), 12)
	assert.equal(count("muxdemux def={NL=2}", "muxdemux label={L1=A}"), 6)
	assert.deepEqual(["pin 1", "up", "lpin 1", "tpin 12"].map(pinTitle), ["Pin 1", "Up", "Left 1", "Top 12"])
})
