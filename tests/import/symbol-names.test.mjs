/** The names of components in TikZ code: short ones, and those whose symbol depends on the style. LaTeX was asked for all of them. */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)
const { annotationOfName, componentOfName } = await import(`${src}scripts/import/symbolNames.ts`)
const { OPTIONS } = await import(`${src}generated/ctikz/options.ts`)

const first = (code) => transformTikz(code).components[0]
const path = (options, before = "") => first(`${before}\\draw (0,0) to[${options}] (2,0);`)

test("upper and lower case, and names that look like others", () => {
	for (const [name, id] of [
		["R", "american resistor"],
		["vR", "variable american resistor"],
		["pR", "american potentiometer"],
		["sR", "american resistive sensor"],
		["shD", "empty Shockley diode"],
		["C", "capacitor"],
		["vC", "variable capacitor"],
		["VC", "empty varcap"],
		["VCo", "empty varcap"],
		["vco", "vco"],
		["eC", "ecapacitor"],
		["thR", "thermistor"],
		["D*", "full diode"],
		["D-", "stroke diode"],
		["Do", "empty diode"],
		["resistor", "american resistor"],
		["spst", "closing switch"],
	]) {
		assert.equal(path(name)?.id, id, name)
	}
})

test("without a style in the source, the names mean what they mean in CircuiTikZ without package options", () => {
	assert.equal(path("V").id, "european voltage source")
	assert.equal(path("I").id, "european current source")
	assert.equal(path("L").id, "cute inductor")
	assert.equal(path("vL").id, "variable cute inductor")
	assert.equal(first("\\node[not port] at (0,0) {};").id, "american not port")
	assert.equal(first("\\node[schmitt port] at (0,0) {};").id, "schmitt")
	// the Designer exports it like this, and assumes european ports
	assert.deepEqual([path("inline not").id, path("inline not").options], ["inline not", undefined])
})

test("the style of the source decides, also as a package option", () => {
	for (const [before, name, id] of [
		["\\ctikzset{american}", "V", "american voltage source"],
		["\\ctikzset{european}", "R", "european resistor"],
		["\\ctikzset{european}", "L", "european inductor"],
		["\\ctikzset{cute}", "L", "cute inductor"],
		["\\ctikzset{voltage=raised}", "V", "american voltage source"],
		["\\ctikzset{voltage=straight}", "V", "european voltage source"],
		["\\ctikzset{diode=stroke}", "D", "stroke diode"],
		["\\ctikzset{current=american}", "I", "american current source"],
		// as in CircuiTikZ, they follow the voltages
		["\\ctikzset{current=american}", "cI", "european controlled current source"],
		["\\ctikzset{voltage=american}", "cI", "american controlled current source"],
		["\\usepackage[europeanresistors]{circuitikz}", "R", "european resistor"],
		["\\usepackage[americaninductor]{circuitikz}", "L", "american inductor"],
		["\\usepackage[americanvoltages]{circuitikz}", "V", "american voltage source"],
		["\\usepackage[american, cuteinductors]{circuitikz}", "L", "cute inductor"],
	]) {
		assert.equal(path(name, before)?.id, id, before + name)
	}
	const { defaults } = transformTikz("\\usepackage[RPvoltages]{circuitikz}\\draw (0,0) to[R] (2,0);")
	assert.equal(defaults["voltage dir"], "RP")
	assert.equal(first("\\ctikzset{logic ports=ieee}\\node[schmitt port] at (0,0) {};").id, "ieeestd schmitt port")
})

test("the value of a source is its voltage or current, of the others the label", () => {
	assert.deepEqual(path("V=$U_1$").voltage, { label: "U_1" })
	assert.equal(path("V=$U_1$").label, undefined)
	assert.deepEqual(path("V<=$U_1$").voltage, { label: "U_1", dir: "<" })
	assert.deepEqual(path("sV_>=$U_1$").voltage, { label: "U_1", pos: "_", dir: ">" })
	assert.equal(path("I=$I_1$").current.label, "I_1")
	assert.equal(path("american voltage source=5").voltage.label, "5")
	assert.equal(path("V=5, l=$U$").label.value, "U")
	assert.equal(path("R=$R_1$").label.value, "R_1")
	assert.equal(first("\\draw[V=5] (0,0) to (2,0);").voltage?.label, "5")
	assert.equal(first("\\node[vcc=5V] at (0,0) {};").label.value, "5V")
	assert.deepEqual(
		["vdd=5V", "vss"]
			.map((name) => first(`\\node[${name}] at (0,0) {};`))
			.map(({ id, label }) => [id, label?.value]),
		[
			["vcc", "5V"],
			["vee", undefined],
		]
	)
})

test("`n=` is the name, `reversed` inverts", () => {
	const { name, invert } = path("D, n=X, reversed")
	assert.deepEqual([name, invert], ["X", true])
})

test("the import knows each path name of CircuiTikZ, except for components that the Designer doesn't have", () => {
	const unknown = Object.entries(OPTIONS.handlers)
		.filter(([key, { path }]) => path && !componentOfName(key.replace("/tikz/", "")))
		.map(([key]) => key.replace("/tikz/", ""))
	assert.deepEqual(unknown.sort(), [
		"crossing",
		"open",
		"pC",
		"polar capacitor",
		"short",
		"three-pins jumper",
		"xing",
	])
	assert.deepEqual(["V", "cV>", "I_<", "csI", "R", "D"].map(annotationOfName), ["v", "v>", "i_<", "i", "l", "l"])
})
