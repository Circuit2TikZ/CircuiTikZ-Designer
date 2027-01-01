/**
 * The components in src/scripts/model: what they read, save and export. Everything here works without a browser.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { LIBRARY } from "../../src/generated/ctikz/library.ts"
import { pathSymbolKind } from "../../src/scripts/model/kinds/pathSymbol.ts"
import { rectangleKind } from "../../src/scripts/model/kinds/rectangle.ts"

const symbolOf = (id) => LIBRARY.find((symbol) => symbol.type === "path" && symbol.id === id)
const isShort = ({ id }) => id === "short" || id === "open"
const pathSymbols = LIBRARY.filter((symbol) => symbol.type === "path" && !isShort(symbol))

const surroundings = {
	settings: { voltages: "european", voltageConvention: "RP", labelOrientation: "smart" },
	font: { size: 10, baselineskip: 12 },
	measure: { label: () => ({ w: 10, h: 7, d: 0 }) },
}
const points = [
	{ x: 0, y: 0 },
	{ x: 100, y: 0 },
]
const resistor = pathSymbolKind(symbolOf("american resistor"))

/** Fails the test if something changes the data */
function freeze(value) {
	if (typeof value === "object" && value !== null) {
		Object.freeze(value)
		Object.values(value).forEach(freeze)
	}
	return value
}

const fullPath = {
	futureField: { a: [1] },
	type: "path",
	points,
	label: { value: "$R_1$", otherSide: true, distance: "0.3cm", color: "#ff0000" },
	id: "american resistor",
	scale: 1.5,
	poles: { start: "circ", end: "ocirc" },
	drawColor: "rgb(197,15,60)",
	lineWidth: "0.8pt",
	name: "R1",
	voltage: { label: "$U$", bump: 2, dir: "<", pos: "^", style: "american" },
	current: { label: "$I,1$", dist: 0.3, backwards: true, start: false, below: true },
	options: { "resistors/scale": 1.2 },
	mirror: true,
	invert: true,
}
const fullRectangle = {
	futureField: 1,
	type: "rect",
	name: "box",
	label: { value: "$x$", anchor: "default", position: "northeast", relativeToComponent: true, distance: "0.5cm" },
	position: { x: 10.123, y: 20 },
	rotation: 45,
	scale: { x: 1, y: -1 },
	fill: { color: "rgb(1,2,3)", opacity: 0.5 },
	stroke: { color: "rgb(4,5,6)", opacity: 0.25, width: "2pt", style: "dashed" },
	size: { x: 100, y: 50 },
	roundedCorners: "3pt",
	text: {
		text: "a_b $x_1$\n50%",
		align: "center",
		justify: "end",
		fontSize: "large",
		innerSep: "2pt",
		color: "#00ff00",
		showPlaceholderText: true,
		useHyphenation: true,
	},
}

test("everything is saved as it was read, in the same order", () => {
	const write = (kind, saved) => JSON.stringify(kind.write(freeze(kind.read(freeze(structuredClone(saved))))))
	assert.equal(write(resistor, fullPath), JSON.stringify(fullPath))
	assert.equal(write(rectangleKind, fullRectangle), JSON.stringify(fullRectangle))
})

test("a new component only saves what it needs", () => {
	assert.deepEqual(resistor.write(resistor.create(points)), { type: "path", points, id: "american resistor" })
	const position = { x: 0, y: 0 }
	assert.deepEqual(rectangleKind.write(rectangleKind.create(false)), { type: "rect", position, size: position })
	const text = rectangleKind.create(true)
	assert.deepEqual(rectangleKind.write({ ...text, ...rectangleKind.finish(text) }), {
		type: "rect",
		position,
		stroke: { opacity: 0 },
		size: position,
		text: { text: "", showPlaceholderText: true },
	})
})

test("old lengths are objects, positions are rounded", () => {
	const saved = {
		points: [{ x: 1.23456, y: 0 }, points[1]],
		label: { value: "a", distance: { value: 1, unit: "mm" } },
	}
	const written = resistor.write(resistor.read(saved))
	assert.deepEqual(written.points[0], { x: 1.235, y: 0 })
	assert.deepEqual(written.label, { value: "a", distance: "1mm" })
})

test("values that can't be used are an error", () => {
	for (const fields of [
		{ points: [points[0]] },
		{ points: [points[0], { x: "a", y: 0 }] },
		{ poles: { start: "star" } },
		{ drawColor: "reddish" },
		{ lineWidth: "thick" },
		{ voltage: { label: "U", style: "martian" } },
	]) {
		assert.throws(() => resistor.read({ points, ...fields }), undefined, JSON.stringify(fields))
	}
	assert.throws(() => rectangleKind.read({ position: points[0] }))
	assert.throws(() => rectangleKind.read({ ...fullRectangle, stroke: { style: "wavy" } }))
})

test("TikZ code", () => {
	const component = resistor.read({
		...fullPath,
		points: [
			{ x: 100, y: 50 },
			{ x: 200, y: -50 },
		],
	})
	assert.equal(
		resistor.tikz(component, resistor.layout(component, surroundings)),
		"\\draw[line width=0.8pt] (2.646, -1.323) to[american resistor, resistors/scale=1.2, " +
			"color={rgb,255:red,197;green,15;blue,60}, mirror, invert, *-o, /tikz/circuitikz/bipoles/length=2.10cm, " +
			"l_={\\textcolor{rgb,255:red,255;green,0;blue,0}{$R_1$}}, label distance=0.18cm, v^<=$U$, voltage/bump b=2, " +
			"voltage=american, i_<={$I,1$}, current/distance=0.3, name=R1] (5.292, 1.323);"
	)
	const box = rectangleKind.read(fullRectangle)
	assert.equal(
		rectangleKind.tikz(box, rectangleKind.layout(box), { createName: () => "N1" }),
		"\\node[shape=rectangle, rotate=45, yscale=-1, fill={rgb,255:red,1;green,2;blue,3}, fill opacity=0.5, " +
			"draw={rgb,255:red,4;green,5;blue,6}, draw opacity=0.25, line width=2pt, " +
			"dash pattern={on 8pt off 8pt}, rounded corners=3pt, minimum width=2.575cm, minimum height=1.252cm]" +
			"(box) at (0.268, -0.529){} node[anchor=west] at ([xshift=0.38cm]box.north east){$x$} " +
			"node[anchor=south, align=center, text width=2.364cm, inner sep=4pt, font=\\large, rotate=45] " +
			"at (0.736, -0.997){\\textcolor{rgb,255:red,0;green,255;blue,0}{a\\_b $x_1$\\\\50\\%}};"
	)
})

test("the drawing is only made again if something it depends on changed", () => {
	const component = resistor.create(points)
	const layout = resistor.layout(component, surroundings)
	const moved = { ...component, points: [points[1], { x: 130, y: 70 }] }
	const next = resistor.layout(moved, surroundings, layout)
	assert.equal(next.drawing, layout.drawing)
	assert.notDeepEqual(next.matrix, layout.matrix)
	assert.notEqual(resistor.layout({ ...moved, scale: 2 }, surroundings, next).drawing, layout.drawing)
	// using a part again gives the same result as drawing everything
	const fresh = resistor.layout(moved, surroundings)
	assert.deepEqual([next.leads, next.matrix, next.key], [fresh.leads, fresh.matrix, fresh.key])
})

test("each row of each path symbol changes what it shows", () => {
	/** Another value for a row */
	const otherValue = (row) => {
		const values = {
			switch: () => !row.value,
			defaultSwitch: () => !row.inherited,
			choice: () => row.entries.find(({ key }) => key !== row.value)?.key,
			buttons: () => row.entries.find(({ key }) => key !== row.value).key,
			number: () => row.slider.max,
			defaultNumber: () => row.slider.max,
			color: () => "rgb(1,2,3)",
			defaultColor: () => "red!50",
			labelText: () => "x",
			name: () => "N5",
			textArea: () => "x",
			symbolText: () => "x",
			pinLabels: () => ({ [row.pins[0]]: { text: "x" } }),
			importedOptions: () => ({}),
		}
		return values[row.type]()
	}
	const check = (component, rowsOf, name) => {
		const rows = rowsOf(component)
		const ids = rows.map(({ id }) => id).filter((id) => id !== "")
		assert.equal(new Set(ids).size, ids.length, `${name}: two rows have the same ID`)
		rows.forEach((row, i) => {
			if (row.type === "header" || row.type === "info") return
			const value = otherValue(row)
			if (value === undefined) return
			const changed = rowsOf({ ...component, ...row.set(value) })
			assert.equal(changed.length, rows.length, `${name}: the rows aren't always the same`)
			const shown = row.type === "color" ? changed[i].value.replace("#010203", value) : changed[i].value
			assert.deepEqual(shown, value, `${name}: ${row.id}`)
		})
	}
	for (const symbol of pathSymbols) {
		const kind = pathSymbolKind(symbol)
		const component = freeze(kind.create(points))
		const layout = kind.layout(component, surroundings)
		check(component, (changed) => kind.rows(changed, layout, () => false), symbol.id)
	}
	check(freeze(rectangleKind.create(false)), (changed) => rectangleKind.rows(changed, () => false), "rectangle")
})
