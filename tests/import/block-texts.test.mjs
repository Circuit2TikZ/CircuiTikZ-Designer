/** The texts inside of blocks, e.g. `twoport, t=ADC`: TikZ import and export, and saved files */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { effectiveParams } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
const { blockText, blockTextOptions, takeBlockText } = await import(`${src}scripts/ctikz/blockTexts.ts`)
const { textProblem } = await import(`${src}scripts/ctikz/latexText.ts`)
const { LIBRARY } = await import(`${src}generated/ctikz/library.ts`)

const code = (type, options) =>
	type === "node" ? `\\node[${options}] at (0, 0){};` : `\\draw (0, 0) to[${options}] (2, 0);`

test("texts come back from the TikZ import as they are exported", () => {
	const withTexts = LIBRARY.filter((component) => component.texts)
	assert.equal(withTexts.length, 15)
	for (const { id, type, texts } of withTexts) {
		for (const text of ["ADC", "0.50", "true", "", "$x_1$, y", "\\small A"]) {
			const set = Object.fromEntries(texts.map((key) => [key, text]))
			const options = blockTextOptions(set)
			const { components, diagnostics } = transformTikz(code(type, [id, ...options].join(", ")))
			assert.deepEqual(diagnostics, [], id)
			assert.deepEqual(components[0].options, set, id)
			for (const key of texts) assert.equal(blockText(key, effectiveParams(type, id, options)), text, id)
		}
	}
})

test("other ways to write a text", () => {
	const read = (type, options) => transformTikz(code(type, options))
	assert.deepEqual(read("path", "twoport, text=A").components[0].options, { t: "A" })
	assert.deepEqual(read("path", "twoportsplit, text in=A, text out=B").components[0].options, { t1: "A", t2: "B" })
	assert.deepEqual(read("node", "fourport, circuitikz/text=A").components[0].options, { t: "A" })
	assert.deepEqual(read("node", "fourport, circuitikz/bipoles/twoport/text=A").components[0].options, { t: "A" })
	// the text color of TikZ
	assert.equal(read("node", "fourport, text=red").components[0].options, undefined)
	assert.notDeepEqual(read("path", "vco, t=A").diagnostics, [])
})

test("texts of save files, also with the keys of older versions", () => {
	const options = { "text": 5, "bipoles/twoport/text in": "A", "t2": "{", "other": 1 }
	assert.equal(takeBlockText("t", options), "5")
	assert.equal(takeBlockText("t1", options), "A")
	assert.equal(takeBlockText("t2", options), undefined)
	assert.deepEqual(options, { t2: "{", other: 1 })
})

test("a text can start with its size", () => {
	for (const text of ["\\small ADC", "\\tiny$x$", "A"]) assert.equal(textProblem(text), "", text)
	for (const text of ["\\smallcaps", "a_1", "A \\small B"]) assert.notEqual(textProblem(text), "", text)
})
