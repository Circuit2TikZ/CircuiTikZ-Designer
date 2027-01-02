/** Inline gates (`to[inline not]`): their shape is the one of the port style of the document, the source or their own */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { documentOptions, isDefaultOption, preparePathSymbol } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)

const placement = { direction: 0, mirror: false, invert: false, scale: 1, voltageConvention: "noold" }
const shape = (id, ...options) => preparePathSymbol(id, options, null, placement).shape

test("the port style selects the shape", () => {
	for (const [id, european, american, ieee] of [
		["inline not", "european not port", "american not port", "ieeestd not port"],
		["inline buffer", "european buffer port", "american buffer port", "ieeestd buffer port"],
		["inline schmitt", "schmitt", "schmitt", "ieeestd schmitt port"],
		["inline invschmitt", "invschmitt", "invschmitt", "ieeestd invschmitt port"],
		["inline tgate", "ieee tgate", "ieee tgate", "ieee tgate"],
		["inline double tgate", "ieee double tgate", "ieee double tgate", "ieee double tgate"],
	]) {
		assert.equal(shape(id), european, id)
		assert.equal(shape(id, "european ports"), european, id)
		assert.equal(shape(id, "american ports"), american, id)
		assert.equal(shape(id, "ieee ports"), ieee, id)
		assert.equal(shape(id, "ieee ports", "american ports"), american, id)
	}
})

test("a component's own port style wins over the one of the document", () => {
	assert.equal(isDefaultOption("path", "inline not", "european ports"), true)
	assert.equal(isDefaultOption("path", "inline not", "ieee ports"), false)
	assert.equal(isDefaultOption("path", "inline not", "american ports"), false)
	documentOptions.defaults = "logic ports=ieee"
	try {
		assert.equal(shape("inline not"), "ieeestd not port")
		assert.equal(shape("inline not", "european ports"), "european not port")
		assert.equal(shape("inline schmitt", "american ports"), "schmitt")
		assert.equal(isDefaultOption("path", "inline not", "ieee ports"), true)
		assert.equal(isDefaultOption("path", "inline not", "european ports"), false)
	} finally {
		documentOptions.defaults = ""
	}
})

test("the TikZ import keeps the port style of the source", () => {
	const options = (code) => {
		const { components, diagnostics } = transformTikz(code)
		assert.deepEqual(
			diagnostics.filter(({ code }) => code !== "applied-ctikzset"),
			[],
			code
		)
		return components[0].options
	}
	const path = (list) => `\\draw (0,0) to[${list}] (2,0);`
	assert.equal(options(path("inline not")), undefined)
	assert.deepEqual(options(path("inline not, ieee ports")), { "ieee ports": true })
	assert.deepEqual(options(`\\ctikzset{logic ports=ieee}${path("inline buffer")}`), { "ieee ports": true })
	assert.deepEqual(options(`\\ctikzset{logic ports=american}${path("inline not")}`), { "american ports": true })
	assert.deepEqual(options(`\\ctikzset{logic ports=ieee}${path("inline not, european ports")}`), {
		"european ports": true,
	})
	assert.equal(options(`\\ctikzset{logic ports=european}${path("inline not")}`), undefined)
	// these have only one shape
	assert.equal(options(`\\ctikzset{logic ports=ieee}${path("inline tgate")}`), undefined)
})

test("the text inside of a gate becomes its label, with a note", () => {
	const { components, diagnostics } = transformTikz("\\draw (0,0) to[inline not=I1] (2,0) to[R=1k] (4,0);")
	assert.equal(components[0].label.value, "I1")
	assert.deepEqual(
		diagnostics.map(({ code }) => code),
		["text-as-label"]
	)
})
