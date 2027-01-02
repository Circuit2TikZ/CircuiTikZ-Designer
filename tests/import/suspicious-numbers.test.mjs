/** Numbers which something else follows, e.g. `rotate=9x0`: LaTeX stops with an error, the import warns and uses the start */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)

const messages = (code) =>
	transformTikz(code)
		.diagnostics.filter((d) => d.code === "suspicious-number")
		.map((d) => d.message)

test("one warning for each number that is cut off, with the value that was used", () => {
	for (const [code, text, consequence] of [
		["\\node[nmos, rotate=9x0] at (1,1) {};", "rotate=9x0", "used 9"],
		["\\node[nmos, rotate=9§0] at (1,1) {};", "rotate=9§0", "used 9"],
		["\\node[nmos, scale=2x] at (1,1) {};", "scale=2x", "used 2"],
		["\\node[nmos, xscale=-1.5x] at (1,1) {};", "xscale=-1.5x", "used -1.5"],
		["\\node[nmos, yscale=2x] at (1,1) {};", "yscale=2x", "used 2"],
		// two paths in the scope
		["\\begin{scope}[scale=2x]\\draw (0,0) to[R] (2,0) to[C] (4,0);\\end{scope}", "scale=2x", "used 2"],
		[
			"\\begin{scope}[opacity=0.5x]\\draw (0,0) -- (2,0);\\draw (0,1) -- (2,1);\\end{scope}",
			"opacity=0.5x",
			"used 0.5",
		],
		["\\begin{tikzpicture}[rotate=9x0]\\draw (0,0) to[R] (2,0);\\end{tikzpicture}", "rotate=9x0", "used 9"],
		["\\draw (0,0) to[R, v=$u$, voltage/bump b=1x5] (2,0);", "voltage/bump b=1x5", "used 1"],
		["\\draw (0,0) to[R, v=$u$, voltage/shift=1x5] (2,0);", "voltage/shift=1x5", "used 1"],
		["\\draw (0,0) to[R, i=$i$, current/distance=0.2x] (2,0);", "current/distance=0.2x", "used 0.2"],
		["\\draw[fill=red, fill opacity=0.5x] (0,0) rectangle (2,2);", "fill opacity=0.5x", "used 0.5"],
		["\\draw (0,0) to[R] node[pos=0.3x]{a} (2,0);", "pos=0.3x", "used 0.3"],
		["\\draw ([xshift=2xcm]1,1) -- (2,0);", "xshift=2xcm", "ignored it"],
		["\\ctikzset{resistors/scale=1x5}\\draw (0,0) to[R] (2,0);", "resistors/scale=1x5", "ignored it"],
		["\\ctikzset{resistors/thickness=1x5}\\draw (0,0) to[R] (2,0);", "resistors/thickness=1x5", "ignored it"],
	]) {
		assert.deepEqual(messages(code), [`The number in "${text}" might not be correct - ${consequence}.`], code)
	}
	const kept = "kept it for the export, but it isn't drawn"
	assert.deepEqual(messages("\\draw (0,0) to[R, resistors/thickness=2x] (2,0);"), [
		`The number in "resistors/thickness=2x" might not be correct - ${kept}.`,
	])
	assert.deepEqual(messages("\\node[dipchip, circuitikz/multipoles/dipchip/width=2x] at (1,1) {};"), [
		`The number in "circuitikz/multipoles/dipchip/width=2x" might not be correct - ${kept}.`,
	])
})

test("the numbers of coordinates", () => {
	for (const [code, text, used] of [
		["\\draw (9x0,1) -- (2,0);", "9x0", "9"],
		["\\draw (9§0,1) -- (2,0);", "9§0", "9"],
		["\\draw (0,0) -- (1cm3,1);", "1cm3", "1"],
		["\\draw (0,0) -- (3x0:1);", "3x0", "3"],
		["\\node[nmos] at (1.5.2,1) {};", "1.5.2", "1.5"],
	]) {
		assert.deepEqual(messages(code), [`The number "${text}" might not be correct - used ${used}.`], code)
	}
})

test("no number is claimed to be used if the coordinate can't be read", () => {
	assert.deepEqual(messages("\\draw (9x0,foo) -- (2,0) -- (3,0);"), [])
})

test("the warning points at the number", () => {
	const { line, column } = transformTikz(
		"\\draw (0,0) -- (2,0);\n\\node[nmos, rotate=9x0] at (1,1) {};"
	).diagnostics.find((d) => d.code === "suspicious-number")
	assert.deepEqual([line, column], [2, 13])
})

test("valid numbers are read without a message", () => {
	for (const [value, rotation] of [
		["90", 90],
		[" 90 ", 90],
		["{90}", 90],
		["+90", 90],
		["-90.", -90],
		["-.5", -0.5],
		["9e1", 90],
		["90pt", 90],
	]) {
		const { components, diagnostics } = transformTikz(`\\node[nmos, rotate=${value}] at (1,1) {};`)
		assert.deepEqual(diagnostics, [], value)
		assert.equal(components[0].rotation, rotation, value)
	}
	for (const code of [
		"\\draw (1 cm, -2.5mm) -- ++(.5,+1) -- (30:2cm) -- (1e0,2);",
		"\\draw[opacity=0.5, line width=1pt, rounded corners=2pt] (0,0) rectangle (2,2);",
		"\\draw[red!50] (0,0) to[R, v=$u$, voltage/shift=0.5, bipoles/length=2cm] (2,0);",
	]) {
		assert.deepEqual(transformTikz(code).diagnostics, [], code)
	}
})

test("options without a readable number are reported, not dropped or replaced", () => {
	for (const option of ["voltage/shift=x", "label distance=2xpt"]) {
		const { diagnostics } = transformTikz(`\\draw (0,0) to[R, v=$u$, l=$R$, ${option}] (2,0);`)
		assert.match(diagnostics[0]?.message ?? "", new RegExp(`Option "${option}" was not imported`), option)
	}
	const { components, diagnostics } = transformTikz("\\draw[rounded corners=2xpt] (0,0) rectangle (2,2);")
	assert.equal(components[0].roundedCorners, undefined)
	assert.match(diagnostics[0].message, /rounded corners=2xpt/)
	assert.match(transformTikz("\\draw[red!0x10] (0,0) -- (2,0);").diagnostics[0].message, /red!0x10/)
})

test("calculations", () => {
	const at = (coordinate) => {
		const { components, diagnostics } = transformTikz(`\\node[nmos] at (${coordinate}) {};`)
		assert.deepEqual(diagnostics, [], coordinate)
		const { x, y } = components[0].position
		return [x, -y].map((px) => Math.round((px * 127) / 48) / 100 + 0)
	}
	// with the results of LaTeX
	for (const [coordinate, ...expected] of [
		["1+1,0.5*2", 2, 1],
		["{2*1},{sin(90)}", 2, 1],
		["1,-2^2", 1, -4],
		["1,{2+3*4/6-1}", 1, 3],
		["{2^3^2/100},{5/-2}", 0.64, -2.5],
		["{3-2-1},{8/4/2}", 0, 1],
		["{max(1,2)},{min(1,2)}", 2, 1],
		["{pi},{mod(7,4)}", 3.14, 3],
		["30+60:1+1", 0, 2],
		// without a unit, it is pt as soon as another number has one
		["2*1cm,1.5mm*2", 2, 0.3],
		["1cm+1,1", 1.04, 1],
		["[xshift=2*1cm]0,0", 2, 0],
	]) {
		assert.deepEqual(at(coordinate), expected, coordinate)
	}
	const options = (code) => {
		const { components, diagnostics } = transformTikz(code)
		assert.deepEqual(diagnostics, [], code)
		return components[0]
	}
	assert.equal(options("\\node[nmos, rotate=45+45] at (1,1) {};").rotation, 90)
	assert.equal(options("\\node[nmos, rotate={2*30}] at (1,1) {};").rotation, 60)
	assert.equal(options("\\draw[line width=2*0.4pt] (0,0) -- (1,0);").stroke.width, "0.8pt")
	for (const broken of ["1+,0", "sin(,0", "1++x,0", "1/0,0"]) {
		assert.notDeepEqual(transformTikz(`\\draw (${broken}) -- (2,0);`).diagnostics, [], broken)
	}
})
