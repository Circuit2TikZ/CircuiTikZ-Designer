/**
 * What the app exports has to come back from the TikZ import. The components need a browser, so this imports code as
 * the app writes it and compares the saved components.
 */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { keepLook } = await import(`${src}scripts/ctikz/keepLook.ts`)
const { tikzOption } = await import(`${src}scripts/ctikz/optionSwitches.ts`)
const { prepareArrow } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
const { parseOption } = await import(`${src}scripts/save/legacyOptions.ts`)
const { choiceValues, isStyleChoice } = await import(`${src}scripts/ctikz/styleChoices.ts`)
const { circuitikzValue } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
const { LIBRARY } = await import(`${src}generated/ctikz/library.ts`)

/** The only component of the code, and the messages */
function importOne(code) {
	const { components, diagnostics } = transformTikz(code)
	assert.equal(components.length, 1, code)
	return { component: components[0], messages: diagnostics.map((d) => d.message) }
}

/** A component of the library with options, as the app writes it */
function write({ type, id }, options) {
	const list = Object.entries(options).map(([key, value]) => tikzOption(key, value, type === "node"))
	const all = [id, ...list].join(", ")
	return type === "node" ? `\\node[${all}] at (0, 0){};` : `\\draw (0, 0) to[${all}] (2, 0);`
}

function assertOptions(entry, options) {
	const code = write(entry, options)
	const { component, messages } = importOne(code)
	assert.deepEqual(component.options, options, code)
	assert.deepEqual(messages, [], code)
}

test("rounded corners of wires, polygons and rectangles", () => {
	for (const path of ["(0,0) -- (2,0) -- (2,-2)", "(0,0) -- (2,0) -- (2,-2) -- cycle", "(0,0) rectangle (2,2)"]) {
		const { component, messages } = importOne(`\\draw[line width=1pt, rounded corners=7.5pt] ${path};`)
		assert.deepEqual(component.roundedCorners, { value: 7.5, unit: "pt" }, path)
		assert.deepEqual(messages, [], path)
	}
	assert.equal(importOne("\\draw[line width=1pt] (0,0) -- (2,0);").component.roundedCorners, undefined)
})

test("the side of a current that the key leaves out", () => {
	const below = (options, before = "") => {
		const { components } = transformTikz(`${before}\\draw (0,0) to[${options}] (2,0);`)
		return components[0].current.below ?? false
	}
	// the default of a source with a reversed voltage is below
	assert.equal(below("american voltage source, v<=$u$, i=$i$"), true)
	assert.equal(below("american voltage source, v<=$u$, i^=$i$"), false)
	assert.equal(below("american voltage source, v=$u$, i=$i$"), false)
	assert.equal(below("american voltage source, i=$i$"), false)
	assert.equal(below("american resistor, v<=$u$, i=$i$"), false)
	assert.equal(below("american resistor, i_=$i$"), true)
	assert.equal(below("american voltage source, v<=$u$, i=$i$", "\\ctikzset{voltage dir=RP}"), false)
})

test("every value of every choice, also CircuiTikZ's own", () => {
	let count = 0
	for (const entry of LIBRARY) {
		const keys = new Map()
		for (const option of [...entry.options, ...entry.choices.flatMap((choice) => choice.options)]) {
			const [key, value] = parseOption(option.name)
			if (typeof value === "boolean") continue
			const own = isStyleChoice(key) ? choiceValues(key) : [circuitikzValue(entry.type, entry.id, key)]
			keys.set(key, new Set([...(keys.get(key) ?? []), value, ...own.filter((v) => v !== undefined)]))
		}
		for (const [key, values] of keys) {
			for (const value of values) {
				assertOptions(entry, { [key]: value })
				count++
			}
		}
	}
	assert.ok(count > 80, `only ${count} values`)
})

test("settings that an import has written into the components", () => {
	const settings = {
		"bipoles/thickness": 5,
		"tripoles/thickness": 0.8,
		"resistors/scale": 1.6,
		"diodes/scale": 0.6,
		"transistors/arrow pos": "end",
		"logic ports draw input leads": "false",
		"sources/fill": "rgb,255:red,30;green,140;blue,200",
		"nodes width": 0.1,
	}
	const plain = LIBRARY.map(({ type, id }) => ({ type, id }))
	const kept = keepLook(plain, settings).components
	const withOptions = kept.flatMap((component, i) => (component.options ? [[LIBRARY[i], component.options]] : []))
	assert.ok(withOptions.length > 100)
	for (const [entry, options] of withOptions) {
		const { component } = importOne(write(entry, options))
		assert.deepEqual(component.options, options, write(entry, options))
	}
})

test("settings of voltages and currents", () => {
	const code = "\\draw (0,0) to[american resistor, current arrow scale=4, voltage/bump a=0.5, v=$u$, i=$i$] (2,0);"
	const { component, messages } = importOne(code)
	assert.deepEqual(component.options, { "current arrow scale": 4, "voltage/bump a": 0.5 })
	assert.deepEqual(messages, [])
})

test("options that the component doesn't read are still reported", () => {
	for (const code of [
		"\\draw (0,0) to[american resistor, tripoles/thickness=3] (2,0);",
		"\\node[nmos, resistors/scale=3] at (0,0){};",
		"\\node[nmos, transistors/scale=3] at (0,0){};", // needs circuitikz/
	]) {
		const { component, messages } = importOne(code)
		assert.equal(component.options, undefined, code)
		assert.equal(messages.length, 1, code)
	}
})

test("the arrow of a current has the arrow scale of the component", () => {
	const size = (scale) => JSON.stringify(prepareArrow(1, 0.4, scale).draw(() => undefined))
	assert.notEqual(size(4), size(16))
	assert.equal(size(16), size(undefined))
})

test("labels with commas and brackets", () => {
	const { component, messages } = importOne("\\draw (0,0) to[american resistor, v={$a=b, c[1]$}, i={$x, y$}] (2,0);")
	assert.equal(component.voltage.label, "$a=b, c[1]$")
	assert.equal(component.current.label, "$x, y$")
	assert.deepEqual(messages, [])
})

test("the text of a label stays as it is, with and without formulas", () => {
	for (const text of ["Load", "Load $R_1$", "$a$ and $b$", "$\\text{a $x$}$", "R_1"]) {
		const path = importOne(`\\draw (0,0) to[american resistor, l={${text}}, v=${text}, i=${text}] (2,0);`).component
		assert.deepEqual([path.label.value, path.voltage.label, path.current.label], [text, text, text])
		const label = `node[anchor=north] at (N1.south){\\textcolor{red}{${text}}}`
		const { component } = importOne(`\\node[npn] (N1) at (0, 0){} ${label};`)
		assert.deepEqual([component.label.value, component.label.color], [text, "#ff0000"])
	}
	assert.equal(importOne("\\draw (0,0) to[R, l=$$, v=$ $] (2,0);").component.label, undefined)
})

test("characters of texts and arrow tips are no mistakes, others are", () => {
	const unrecognised = (code) => transformTikz(code).diagnostics.filter((d) => d.code === "lex-illegal").length
	assert.equal(unrecognised('\\node at (0,0) {ü € <a> "q" it\'s};'), 0)
	assert.equal(unrecognised("\\draw (0,0) to[R, l={$u'(t)$}, v=$u'$] (2,0);"), 0)
	assert.equal(unrecognised("\\draw[|-|] (0,0) -- (2,0);"), 0)
	assert.equal(unrecognised("\\node[twoport, t=5 €] at (0,0) {};"), 0)
	const { component, messages } = importOne("\\draw (0,0) to[R, l=5 €, v=ü'] (2,0);")
	assert.equal(component.label.value, "5 €")
	assert.equal(component.voltage.label, "ü'")
	assert.deepEqual(messages, [])
	// an option that isn't known because of the character is still reported, once
	assert.match(
		importOne("\\draw (0,0) to[R, §x=1] (2,0);").messages.join("\n"),
		/^[^\n]*"§x=1" was not imported[^\n]*$/
	)
	assert.equal(unrecognised("\\draw (0,0) § (2,0);"), 1)
	assert.equal(unrecognised("\\resizebox{1cm}{!}{\\begin{circuitikz}\\draw (0,0) § (2,0);\\end{circuitikz}}"), 1)
})

test("scopes without options come back as groups", () => {
	const line = "\\draw (0,0) -- (1,0);"
	const scope = (body, options = "") => `\\begin{scope}${options}${body}\\end{scope}`
	const shape = (list) => list.map((c) => (c.type === "group" ? shape(c.components) : c.type))
	const tree = (code) => shape(transformTikz(code).components)
	assert.deepEqual(tree(scope(line + scope(line + line)) + line), [["wire", ["wire", "wire"]], "wire"])
	assert.deepEqual(tree(scope(line)), ["wire"])
	assert.deepEqual(tree(scope(line + line, "[red]")), ["wire", "wire"])
	assert.deepEqual(tree(`\\begin{scope}${line}${line}`), [["wire", "wire"]])
})
