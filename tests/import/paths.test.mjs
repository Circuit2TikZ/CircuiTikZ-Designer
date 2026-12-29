/** The TikZ import of paths with several parts, round shapes and the style of scopes */
import test from "node:test"
import assert from "node:assert/strict"

const { transformTikz } = await import(new URL("../../src/scripts/import/tikzTransformer.ts", import.meta.url).href)

const cm = (px) => Math.round((px / (4800 / 127)) * 1000) / 1000 + 0
/** The points in TikZ's coordinates */
const points = (component) => component.points.map((p) => [cm(p.x), cm(-p.y)])
const importAll = (code) => transformTikz(code).components
const codes = (code) => transformTikz(code).diagnostics.map((d) => d.code)
const styleOf = (code) => importAll(code).map((c) => c.stroke)

const red = "rgb(255,0,0)"
const green = "rgb(0,255,0)"
const blue = "rgb(0,0,255)"

test("a coordinate without a connector starts a new part", () => {
	for (const [path, expected] of [
		[
			"(0,0) -- (1,0) (2,0) -- (3,0)",
			[
				[
					[0, 0],
					[1, 0],
				],
				[
					[2, 0],
					[3, 0],
				],
			],
		],
		[
			"(0,0) -- (1,0) ++(1,0) -- ++(1,0)",
			[
				[
					[0, 0],
					[1, 0],
				],
				[
					[2, 0],
					[3, 0],
				],
			],
		],
		[
			"(0,0) to[R] (1,0) (2,0) to[C] (3,0)",
			[
				[
					[0, 0],
					[1, 0],
				],
				[
					[2, 0],
					[3, 0],
				],
			],
		],
		[
			"(0,0) (1,0) -- (2,0) (3,0)",
			[
				[
					[1, 0],
					[2, 0],
				],
			],
		],
		[
			"plot coordinates {(0,0) (1,1) (2,0)}",
			[
				[
					[0, 0],
					[1, 1],
					[2, 0],
				],
			],
		],
	]) {
		assert.deepEqual(importAll(`\\draw ${path};`).map(points), expected, path)
	}
	const types = (code) => importAll(code).map((c) => c.type)
	assert.deepEqual(types("\\draw (0,0) -- (1,0) -- (1,1) -- cycle (3,0) -- (4,0);"), ["polygon", "wire"])
	assert.deepEqual(types("\\draw (0,0) rectangle (1,1) (2,0) rectangle (3,1);"), ["rect", "rect"])
	assert.deepEqual(types("\\draw (0,0) -- (1,0) circle (2pt) -- (2,0);"), ["ellipse", "wire"])
})

test("a component that closes the path is kept", () => {
	const code = "\\draw (0,0) to[R] (1,0) -- (1,1) to[C] cycle;"
	const ids = importAll(code).map((c) => c.id ?? c.type)
	assert.deepEqual(ids, ["american resistor", "wire", "capacitor"])
	assert.deepEqual(codes(code), [])
})

test("only the last part of a path has arrow tips, unless it is closed", () => {
	const tips = (path) => importAll(`\\draw[latex->] ${path};`).map((c) => [c.startArrow, c.endArrow])
	assert.deepEqual(tips("(0,0) -- (1,0) (2,0) -- (3,0)"), [
		[undefined, undefined],
		["latex", "to"],
	])
	assert.deepEqual(tips("(0,0) -- (1,0) (2,0) circle (0.1)"), [
		[undefined, undefined],
		[undefined, undefined],
	])
})

test("circles and ellipses", () => {
	for (const [path, x, y, width, height, rotation] of [
		["(1,2) circle (1)", 1, 2, 2, 2],
		["(1,2) circle[radius=5mm]", 1, 2, 1, 1],
		["(1,2) ellipse (2 and 1)", 1, 2, 4, 2],
		["(1,2) ellipse[x radius=2, y radius=1]", 1, 2, 4, 2],
		["[rotate=30] (0,0) ellipse (2 and 1)", 0, 0, 4, 2, 30],
		["[rotate=90] (1,0) circle (1)", 0, 1, 2, 2],
		["(0,0) arc (0:360:1)", -1, 0, 2, 2],
	]) {
		const [ellipse, ...others] = importAll(`\\draw${path.startsWith("[") ? "" : " "}${path};`)
		assert.deepEqual(others, [], path)
		assert.equal(ellipse.type, "ellipse", path)
		assert.deepEqual([cm(ellipse.position.x), cm(-ellipse.position.y)], [x, y], path)
		// the size includes the line width
		const lineWidth = (0.4 * 4) / 3
		assert.deepEqual([cm(ellipse.size.x - lineWidth), cm(ellipse.size.y - lineWidth)], [width, height], path)
		assert.equal(ellipse.rotation, rotation, path)
		assert.deepEqual(codes(`\\draw ${path};`), [], path)
	}
	assert.ok(codes("\\draw (0,0) circle;").includes("transform-round-shape"))
})

test("an arc is a straight wire to its end, with a message", () => {
	for (const arc of [
		"arc (0:90:1)",
		"arc[start angle=0, end angle=90, radius=1cm]",
		"arc[start angle=0, delta angle=90, x radius=1, y radius=1]",
	]) {
		const code = `\\draw (0,0) ${arc} -- (2,0);`
		assert.deepEqual(
			importAll(code).map(points),
			[
				[
					[0, 0],
					[-1, 1],
					[2, 0],
				],
			],
			arc
		)
		assert.deepEqual(codes(code), ["transform-curve"], arc)
	}
})

test("a grid is skipped with a message", () => {
	const code = "\\draw (0,0) grid[step=0.5] (2,2) -- (3,3);"
	assert.deepEqual(importAll(code).map(points), [
		[
			[2, 2],
			[3, 3],
		],
	])
	assert.ok(codes(code).includes("transform-grid"))
})

test("paths and nodes inherit the style of their scopes", () => {
	const scope = (options, body) => `\\begin{scope}[${options}]${body}\\end{scope}`
	const line = "\\draw (0,0) -- (1,0);"
	const thin = { width: "0.4pt" }

	assert.deepEqual(styleOf(scope("red, thick, dashed", line) + line), [
		{ color: red, width: "0.8pt", style: "dashed" },
		thin,
	])
	assert.deepEqual(styleOf(`\\begin{tikzpicture}[thick]${line}\\end{tikzpicture}`), [{ width: "0.8pt" }])
	// the innermost one wins, then the path's own
	assert.deepEqual(styleOf(scope("red", scope("blue", line) + line)), [
		{ color: blue, ...thin },
		{ color: red, ...thin },
	])
	assert.deepEqual(styleOf(scope("draw=blue, thick", "\\draw[red, thin] (0,0) -- (1,0);")), [{ color: red, ...thin }])
	assert.deepEqual(styleOf(scope("red", "\\node[draw] at (0,0) {};")), [{ color: red, ...thin }])

	const [resistor, npn] = importAll(scope("red, thick", "\\draw (0,0) to[R] (2,0);\\node[npn] at (0,0) {};"))
	assert.deepEqual([resistor.drawColor, resistor.lineWidth], [red, "0.8pt"])
	assert.deepEqual([npn.drawColor, npn.lineWidth], [red, "0.8pt"])

	const [first, second] = importAll(scope("->", `${line}\\draw[-] (0,0) -- (1,0);`))
	assert.deepEqual([first.endArrow, second.endArrow], ["to", undefined])
})

test("draw and fill of a scope only set the colors", () => {
	const square = "(0,0) rectangle (1,1);"
	const scope = (body) => importAll(`\\begin{scope}[draw=blue, fill=green]${body}\\end{scope}`)[0]
	assert.deepEqual([scope(`\\draw ${square}`).stroke.color, scope(`\\draw ${square}`).fill], [blue, undefined])
	assert.deepEqual(scope(`\\fill ${square}`).fill, { color: green })
	assert.deepEqual(scope(`\\fill[red] ${square}`).fill, { color: red })
	assert.deepEqual(scope(`\\path ${square}`).stroke, { opacity: 0 })
})

test("options of a scope that are lost are reported once", () => {
	const code = "\\begin{scope}[red, xshift=1cm, double]\\draw (0,0) -- (1,0);\\draw (0,0) -- (1,0);\\end{scope}"
	assert.deepEqual(codes(code), ["unsupported-option"])
})
