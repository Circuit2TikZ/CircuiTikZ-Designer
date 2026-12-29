/** The TikZ import reports the options of a path that it can't use, and only those. */
import test from "node:test"
import assert from "node:assert/strict"

const { transformTikz } = await import(new URL("../../src/scripts/import/tikzTransformer.ts", import.meta.url).href)

/** The options that were reported as not imported */
const reported = (code) =>
	transformTikz(code)
		.diagnostics.filter((d) => d.code === "unsupported-option")
		.map((d) => /^Option "(.*?)" was/.exec(d.message)[1])

test("options that are lost are reported once", () => {
	for (const [code, options] of [
		["\\draw[decorate, double] (0,0) -- (2,0);", ["decorate", "double"]],
		["\\draw[double] (0,0) rectangle (2,2);", ["double"]],
		["\\draw[double] (0,0) circle (1);", ["double"]],
		["\\draw[double] (0,0) -- (2,0) -- (2,2) -- cycle;", ["double"]],
		["\\draw[double] (0,0) -- (1,0) to[R] (3,0) -- (4,0);", ["double"]],
		["\\draw[double] (0,0) to[R] (3,0);", ["double"]],
		["\\draw[R, double] (0,0) -- (2,0);", ["double"]],
		["\\draw[fill=red] (0,0) -- (2,0) -- (2,2);", ["fill=red"]],
		["\\draw (0,0) to[bend left=30] (2,0);", ["bend left=30"]],
	]) {
		assert.deepEqual(reported(code), options, code)
	}
})

test("options that are used are not reported", () => {
	for (const code of [
		"\\draw (0,0) -- (2,0);",
		"\\draw[red, thick, dashed, rounded corners=3pt] (0,0) -- (2,0);",
		"\\draw[-, fill=none, draw opacity=0.5] (0,0) -- (2,0) -- (2,2);",
		"\\draw[scale=2, xshift=1cm, rotate=30] (0,0) -- (2,0);",
		"\\draw[line width=1pt, color=blue] (0,0) to[R] (2,0) to[short] (4,0);",
		"\\draw[fill=red, fill opacity=0.5] (0,0) rectangle (2,2);",
		"\\draw[fill=red] (0,0) -- (2,0) -- (2,2) -- cycle;",
		"\\draw[R=1k, line width=1pt] (0,0) -- (2,0);",
	]) {
		assert.deepEqual(reported(code), [], code)
	}
})
