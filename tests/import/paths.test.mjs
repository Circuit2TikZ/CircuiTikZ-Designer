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

/** The colours of the texts, null for the default one */
const textColors = (code) =>
	importAll(code)
		.filter((c) => c.text)
		.map((c) => c.text.color ?? null)

test("a text has the colour that it has in LaTeX", () => {
	const scope = (options, body) => `\\begin{scope}[${options}]${body}\\end{scope}`
	const node = "\\node at (0,0) {a};"
	for (const [code, ...expected] of [
		[node, null],
		["\\node[red] at (0,0) {a};", "#ff0000"],
		["\\node[color=red] at (0,0) {a};", "#ff0000"],
		["\\node[text=blue] at (0,0) {a};", "#0000ff"],
		["\\node[red] at (0,0) {\\textcolor{blue}{a}};", "#0000ff"],
		// the last one counts, and `draw` is only for the outline
		["\\node[text=blue, red, draw] at (0,0) {a};", "#ff0000"],
		["\\node[red, text=blue, draw] at (0,0) {a};", "#0000ff"],
		["\\node[draw=red] at (0,0) {a};", null],
		["\\node[circle, draw, red] at (0,0) {a};", "#ff0000"],
		[scope("red", node), "#ff0000"],
		[scope("text=blue", node), "#0000ff"],
		[scope("text=blue", "\\node[red] at (0,0) {a};"), "#ff0000"],
		[scope("red", node) + node, "#ff0000", null],
		// nodes inherit from their path, but not the other way round
		["\\draw[red] (0,0) -- (1,0) node {a};", "#ff0000"],
		["\\draw[text=blue] (0,0) -- (1,0) node {a};", "#0000ff"],
		["\\draw[draw=red] (0,0) -- (1,0) node {a};", null],
		["\\draw (0,0) node[red] {a} -- (1,0) node {b};", "#ff0000", null],
	]) {
		assert.deepEqual(textColors(code), expected, code)
		assert.deepEqual(codes(code), [], code)
	}
	assert.deepEqual(codes("\\node[text=foo] at (0,0) {a};"), ["transform-color"])

	// symbols and shapes on a path, too
	assert.equal(importAll("\\draw[red] (0,0) -- (1,0) node[npn] {};")[1].drawColor, red)
	assert.equal(importAll("\\draw[red] (0,0) -- (1,0) node[draw] {a};")[1].stroke.color, red)
})

test("an edge is a line of its own", () => {
	const wires = (code) =>
		importAll(code)
			.filter((c) => c.type === "wire")
			.map((c) => [...points(c).flat(), c.stroke.color ?? null, c.endArrow ?? null])
	for (const [code, ...expected] of [
		// it is drawn even if the path isn't, and the next one starts at the same point
		["\\path (0,0) edge (1,0) edge (0,1);", [0, 0, 1, 0, null, null], [0, 0, 0, 1, null, null]],
		["\\path (1,1) edge ++(1,0) edge ++(0,1);", [1, 1, 2, 1, null, null], [1, 1, 1, 2, null, null]],
		["\\draw (0,0) -- (1,0) edge (2,1) -- (3,0);", [0, 0, 1, 0, 3, 0, null, null], [1, 0, 2, 1, null, null]],
		// with the style of the path
		["\\path[->, red] (0,0) edge (1,0) edge[blue] (0,1);", [0, 0, 1, 0, red, "to"], [0, 0, 0, 1, blue, "to"]],
		["\\begin{scope}[red]\\path (0,0) edge (1,0);\\end{scope}", [0, 0, 1, 0, red, null]],
		["\\draw[shift={(1,0)}] (0,0) edge (1,0);", [1, 0, 2, 0, null, null]],
		// the rest of the path knows its names
		[
			"\\draw (0,0) edge node[coordinate] (m) {} (2,0) (m) -- (1,1);",
			[1, 0, 1, 1, null, null],
			[0, 0, 2, 0, null, null],
		],
	]) {
		assert.deepEqual(wires(code), expected, code)
		assert.deepEqual(codes(code), [], code)
	}
	assert.deepEqual(styleOf("\\path (0,0) edge[draw=none] (1,0);"), [{ opacity: 0 }])
	assert.deepEqual(codes("\\draw (0,0) edge[R] (2,0);"), [])
	assert.deepEqual(codes("\\draw (0,0) edge[bend left] (1,0);"), ["unsupported-option"])

	// a node on it is in the middle, one after it at the start
	const [, on, after] = importAll("\\path (0,0) edge[red] node {x} (2,0) node {y};")
	assert.deepEqual([cm(on.position.x), on.text.color], [1, "#ff0000"])
	assert.deepEqual([cm(after.position.x), after.text.color], [0, undefined])

	assert(codes("\\draw (0,0) edge[loop] (0,0);").includes("transform-edge"))
	assert(codes("\\path (0,0) edge cycle;").includes("transform-edge"))
})

test("a node on a line is where LaTeX puts it", () => {
	const texts = (code) =>
		importAll(code)
			.filter((c) => c.text)
			.map((c) => [cm(c.position.x), cm(-c.position.y)])
	for (const [code, ...expected] of [
		["\\draw (0,0) -- node{x} (2,0);", [1, 0]],
		["\\draw (0,0) to node{x} (2,0);", [1, 0]],
		["\\draw (0,0) -- node[near end]{x} ++(2,0) -- node{y} ++(0,1);", [1.5, 0], [2, 0.5]],
		["\\draw (0,0) -- node[at end]{x} (2,0);", [2, 0]],
		["\\draw (0,0) -- (2,0) node{x};", [2, 0]],
		["\\draw (0,0) -- (2,0) -- (2,1) -- node{x} cycle;", [1, 0.5]],
		["\\draw (0,0) rectangle node{x} (2,1);", [1, 0.5]],
		// the corner is in the middle
		["\\draw (0,0) -| node{x} (2,1);", [2, 0]],
		["\\draw (0,0) |- node{x} (2,1);", [0, 1]],
		["\\draw (0,0) -| (2,1) node[near start]{x} node[near end]{y};", [1, 0], [2, 0.5]],
		// on the line behind the symbol, and on the second half of `short`
		["\\draw (1,1) to[R] node{x} (4,1);", [3.53, 1]],
		["\\draw (1,1) to[battery1, invert] node{x} (4,1);", [3.355, 1]],
		["\\draw (1,1) to[R, bipoles/length=2cm] node{x} (4,1);", [3.65, 1]],
		["\\draw (1,1) to[short, *-*] node{x} (4,1);", [3.25, 1]],
		// a move keeps the last line
		["\\draw (0,0) -- (1,0) (2,0) node[midway]{x};", [0.5, 0]],
	]) {
		const rounded = (points) => points.map((p) => p.map((v) => Math.round(v * 100) / 100 + 0))
		assert.deepEqual(rounded(texts(code)), rounded(expected), code)
		assert.deepEqual(codes(code), [], code)
	}
	const start = (code) => points(importAll(code).at(-1))[0]
	assert.deepEqual(start("\\draw (0,0) -- coordinate (m) (2,0) (m) -- (1,1);"), [1, 0])
	assert.deepEqual(start("\\draw (0,0) -- (2,0) coordinate[pos=.25] (m) (m) -- (1,1);"), [0.5, 0])
})

test("the last color counts", () => {
	const shape = (code) => importAll(code).map((c) => [c.stroke.color ?? null, c.fill?.color ?? null])[0]
	const yellow = "rgb(255,255,0)"
	for (const [code, ...expected] of [
		["\\node[fill=yellow, red] at (0,0) {a};", null, red],
		["\\node[red, fill=yellow] at (0,0) {a};", null, yellow],
		["\\node[draw=blue, red] at (0,0) {a};", red, null],
		["\\draw[draw=blue, fill=yellow, color=red] (0,0) rectangle (1,1);", red, red],
		["\\draw[red, draw=blue, fill=yellow] (0,0) rectangle (1,1);", blue, yellow],
		["\\begin{scope}[fill=yellow, red]\\filldraw (0,0) rectangle (1,1);\\end{scope}", red, red],
	]) {
		assert.deepEqual(shape(code), expected, code)
	}
	assert.equal(importAll("\\node[npn, draw=blue, red] at (0,0) {};")[0].drawColor, red)
})

test("the label of a component has the color that it has in LaTeX", () => {
	const colors = (code) => {
		const [{ drawColor, label }] = importAll(code)
		return [drawColor ?? null, label.color ?? null]
	}
	for (const [code, ...expected] of [
		// in `to[...]`, `red` is for the texts, and `color=red` for the symbol
		["\\draw (0,0) to[R=$a$, red] (2,0);", null, "#ff0000"],
		["\\draw (0,0) to[R, red, l=$a$] (2,0);", null, "#ff0000"],
		["\\draw (0,0) to[R=$a$, color=red] (2,0);", red, null],
		["\\draw (0,0) to[short, *-*, red, l=$a$] (2,0);", null, "#ff0000"],
		["\\draw[red] (0,0) to[R=$a$] (2,0);", red, "#ff0000"],
		["\\draw[red] (0,0) to[R=$a$, blue] (2,0);", red, "#0000ff"],
		["\\draw[red] (0,0) to[R, l={\\textcolor{blue}{$a$}}] (2,0);", red, "#0000ff"],
		["\\draw[draw=red] (0,0) to[R=$a$] (2,0);", red, null],
		["\\draw[text=blue] (0,0) to[R=$a$] (2,0);", null, "#0000ff"],
		["\\draw[R=$a$, red] (0,0) -- (2,0);", red, "#ff0000"],
		["\\begin{scope}[red]\\draw (0,0) to[R=$a$] (2,0);\\end{scope}", red, "#ff0000"],
		["\\node[npn, red] at (0,0) {a};", red, "#ff0000"],
		["\\node[npn, draw=red] at (0,0) {a};", red, null],
		["\\node[npn, text=blue] at (0,0) {a};", null, "#0000ff"],
		["\\node[npn, red] (Q) at (0,0) {} node[anchor=west] at (Q.east) {a};", red, null],
		["\\draw[red] (0,0) -- (2,0) -- (2,1) -- cycle node[anchor=center] at (1,.5) {a};", null, "#ff0000"],
	]) {
		assert.deepEqual(colors(code), expected, code)
		assert.deepEqual(codes(code), [], code)
	}
	for (const option of ["red", "draw=red", "text=red"]) {
		assert.deepEqual(codes(`\\draw (0,0) to[R, ${option}] (2,0);`), ["option-without-effect"])
	}
	// the Designer has no color for these
	assert.deepEqual(codes("\\draw (0,0) to[R, red, v=$u$] (2,0);"), ["unsupported-option"])
})

test("+(x,y) starts at the same point as the relative coordinate after it", () => {
	const wires = (code) =>
		importAll(code)
			.filter((c) => c.points)
			.map((c) => points(c).flat())
	for (const [code, ...expected] of [
		["\\draw (1,1) -- +(0,1) -- +(1,0);", [1, 1, 1, 2, 2, 1]],
		["\\draw (1,1) -- +(0,1) -- ++(1,0) -- ++(1,0);", [1, 1, 1, 2, 2, 1, 3, 1]],
		["\\draw (1,1) -- ++(0,1) -- +(1,0);", [1, 1, 1, 2, 2, 2]],
		// the line goes on from the point that was reached
		["\\draw (1,1) +(0,1) -- ++(2,0);", [1, 2, 3, 1]],
		["\\draw (1,1) -- +(1,1) -- (3,1) -- ++(1,0);", [1, 1, 2, 2, 3, 1, 4, 1]],
		["\\draw (1,1) to[R] +(2,0) -- ++(0,1);", [1, 1, 3, 1], [3, 1, 1, 2]],
		["\\draw (1,1) edge +(1,1) -- ++(1,0);", [1, 1, 2, 1], [1, 1, 2, 2]],
	]) {
		assert.deepEqual(wires(code), expected, code)
		assert.deepEqual(codes(code), [], code)
	}
	const [rectangle] = importAll("\\draw (1,1) rectangle +(2,2);")
	assert.deepEqual([cm(rectangle.position.x), cm(-rectangle.position.y)], [2, 2])
})

test("the options, the name and the position of a node can be in any order", () => {
	for (const parts of [
		"[draw, red] (a) at (1,1)",
		"[draw, red] at (1,1) (a)",
		"(a) [draw, red] at (1,1)",
		"at (1,1) [draw, red] (a)",
		"[draw] (a) [red] at (1,1)",
	]) {
		for (const code of [`\\node ${parts} {b};`, `\\path (0,0) node ${parts} {b};`]) {
			const [{ name, position, text, stroke }] = importAll(code)
			assert.deepEqual([name, cm(position.x), text.text, stroke.color], ["a", 1, "b", red], code)
			assert.deepEqual(codes(code), [], code)
		}
	}
	// the next point of the path isn't a part of it
	assert.deepEqual(points(importAll("\\draw (0,0) coordinate (a) (1,0) -- (2,0);")[0]), [
		[1, 0],
		[2, 0],
	])
})

test("line breaks, sizes and special characters of the text in a node", () => {
	const text = (code) => {
		const [{ text }] = importAll(code)
		return [text.text, text.align, text.fontSize ?? null, text.color ?? null]
	}
	for (const draw of ["", "draw, "]) {
		for (const [options, content, ...expected] of [
			["align=left", "a\\\\b", "a\nb", "left", null, null],
			["align=right", "a\\\\[5pt]b", "a\nb", "right", null, null],
			["align=center", "a\\\\b", "a\nb", "center", null, null],
			// the node fits to a single line, so it stays in its middle
			["align=left", "a", "a", "center", null, null],
			["", "\\small a", "a", "center", "small", null],
			["", "{\\small a}", "a", "center", "small", null],
			["font=\\tiny", "a", "a", "center", "tiny", null],
			["font=\\tiny", "\\Large a", "a", "center", "Large", null],
			["", "\\textcolor{red}{\\small a}", "a", "center", "small", "#ff0000"],
			["", "\\smallskip a\\_b $x_1$", "\\smallskip a_b $x_1$", "center", null, null],
		]) {
			const code = `\\node[${draw}${options}] at (0,0) {${content}};`
			assert.deepEqual(text(code), expected, code)
			assert.deepEqual(codes(code), [], code)
		}
	}
	const [one, two] = ["a", "a\\\\b"].map((t) => importAll(`\\node at (0,0) {${t}};`)[0].size)
	assert(two.y > one.y)
	assert.equal(two.x, one.x)
})

test("only poles that the Designer has are saved", () => {
	const poles = (value) => importAll(`\\draw (0,0) to[R, bipole nodes=${value}] (2,0);`)[0].poles
	const report = (value) => codes(`\\draw (0,0) to[R, bipole nodes=${value}] (2,0);`)
	assert.deepEqual(poles("{circ}{osquarepole}"), { start: "circ", end: "osquarepole" })
	assert.deepEqual(report("{circ}{none}"), [])
	for (const fill of ["red", "{rgb,255:red,1;green,2;blue,3}"]) {
		assert.deepEqual(poles(`{circ}{ocirc, fill=${fill}}`), { start: "circ", end: "ocirc" })
		assert.deepEqual(report(`{circ}{ocirc, fill=${fill}}`), ["unsupported-option"])
	}
	assert.deepEqual(poles("{circ}{foo}"), { start: "circ", end: undefined })
	assert.deepEqual(report("{circ}{foo}"), ["unsupported-option"])
})

test("lines stop at the border of a node", () => {
	// the positions are measured in LaTeX
	const nodes = `
		\\node[draw, minimum width=2cm, minimum height=1cm] (a) at (0,0) {};
		\\node[draw, circle, minimum size=1cm] (b) at (4,0) {};
		\\node[draw, ellipse, minimum width=2cm, minimum height=1cm] (e) at (4,3) {};
		\\node[draw, rotate=30, minimum width=2cm, minimum height=1cm] (r) at (0,3) {};
		\\node[draw, rotate=30, anchor=west, minimum width=2cm, minimum height=1cm] (w) at (0,-11) {};
		\\node[draw, scale=2, minimum width=1cm, minimum height=.5cm] (s) at (4,-11) {};
		\\node[npn] (q) at (8,0) {};
		\\node[mixer, rotate=30] (m) at (12,-6) {};
		\\node[circ] (c) at (8,-3) {};
		\\coordinate (k) at (3,3);
		\\draw (0,-8) to[R, name=R] (2,-6);`
	const before = importAll(nodes).length
	const lines = (code) =>
		importAll(`${nodes}\n${code}`)
			.slice(before)
			.map((c) => points(c).flat())
	for (const [code, ...expected] of [
		["\\draw (a) -- (b);", [1.007, 0, 3.493, 0]],
		["\\draw (a) to (b);", [1.007, 0, 3.493, 0]],
		["\\path (a) edge (b);", [1.007, 0, 3.493, 0]],
		["\\draw (a) to[R] (b);", [1.007, 0, 3.493, 0]],
		["\\draw (e) -- (0,0);", [3.439, 2.579, 0, 0]],
		["\\draw (r) -- (b);", [0.441, 2.669, 3.594, 0.304]],
		["\\draw (w) -- (0,-5);", [0.787, -9.96, 0, -5]],
		["\\draw (w.east) -- (0,-5);", [1.744, -9.993, 0, -5]],
		["\\draw (s) -- (8,-11);", [5.007, -11, 8, -11]],
		// only some symbols have a border
		["\\draw (q) -- (b);", [8, 0, 4.507, 0]],
		["\\draw (m) -- (b);", [11.608, -5.706, 4.406, -0.304]],
		["\\draw (c) -- (b);", [7.955, -2.966, 4.406, -0.304]],
		["\\draw (R) -- (0,0);", [0.959, -6.714, 0, 0]],
		// the corner is in the middle of the node
		["\\draw (a) -| (e);", [1.007, 0, 4, 2.493]],
		["\\draw (a) |- (e);", [0, 0.507, 2.993, 3]],
		// relative points start in the middle
		["\\draw (a) -- ++(3,0) -- ++(0,1);", [1.007, 0, 3, 0, 3, 1]],
		// it leaves the node on the other side
		["\\draw (0,2) -- (a) -- ++(2,0);", [0, 2, 0, 0.507], [1.007, 0, 2, 0]],
		["\\draw (a) -- (b) -- (e) -- cycle;", [1.007, 0, 3.493, 0], [4, 0.507, 4, 2.493]],
		["\\draw (a) -- (3,0) -- (3,3) -- cycle;", [1.007, 0, 3, 0, 3, 3]],
		// points
		["\\draw (a.center) -- (b);", [0, 0, 3.493, 0]],
		["\\draw (k) -- (a.east);", [3, 3, 1.007, 0]],
		["\\draw ([xshift=2cm]a) -- (b);", [2, 0, 3.493, 0]],
	]) {
		const actual = lines(code)
		const isNear =
			actual.length === expected.length &&
			actual.every(
				(line, i) =>
					line.length === expected[i].length && line.every((v, k) => Math.abs(v - expected[i][k]) < 0.005)
			)
		assert(isNear, `${code} ${JSON.stringify(actual)}`)
		assert.deepEqual(codes(`${nodes}\n${code}`), [], code)
	}
	// rectangles and circles use the middle
	const [rectangle] = importAll(`${nodes}\n\\draw (a) rectangle (k);`).slice(before)
	assert.deepEqual([cm(rectangle.position.x), cm(-rectangle.position.y)], [1.5, 1.5])
	// the text of a node without an outline is free, its size is estimated
	const [, line] = importAll("\\node (t) at (0,0) {abcdef}; \\draw (t) -- (5,0);")
	assert(Math.abs(points(line)[0][0] - 0.622) < 0.1)
})

test("a name that is used again", () => {
	const wire = importAll("\\node[draw] (a) at (0,0) {x}; \\coordinate (a) at (1,1); \\draw (a) -- (2,1);").at(-1)
	assert.deepEqual(points(wire)[0], [1, 1])
	assert.equal(importAll("\\node[coordinate] (a) at (1,1) {}; \\draw (a) -- (2,1);").length, 1)
})

test("a text without an outline keeps its rotation and scale, and reports the rest", () => {
	const text = (options) => importAll(`\\node[${options}] at (0,0) {a};`)[0]
	assert.equal(text("rotate=90").rotation, 90)
	assert.equal(text("scale=0.8").text.fontSize, "footnotesize")
	assert.equal(text("draw, scale=2, minimum size=1cm").size.x > 75, true)
	// turned around its anchor: the text goes up from there
	const { position } = text("rotate=90, anchor=west")
	assert(Math.abs(position.x) < 1e-9 && position.y < 0)
	assert.deepEqual(codes("\\node[rotate=90, scale=2, inner sep=2pt, thick, dashed, red, above] at (0,0) {a};"), [])
	assert.deepEqual(codes("\\node[opacity=.5, label=above:x] at (0,0) {a};"), [
		"unsupported-option",
		"unsupported-option",
	])
})
