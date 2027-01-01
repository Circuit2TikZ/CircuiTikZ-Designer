#!/usr/bin/env node
/**
 * Checks for loading save files: npm test (Node 24 or newer)
 *
 * saved-options-0.1.json has all components of the releases since v0.7.0 and of the development version when the table
 * in legacyOptions.ts was made: for each one the option names in the save files and the CircuiTikZ options they stood
 * for. It was collected from the symbols.svg of each release tag and is not updated anymore.
 */
import { readFileSync } from "node:fs"

const src = new URL("../../src/", import.meta.url).href
const { legacyOption, parseOption } = await import(`${src}scripts/save/legacyOptions.ts`)
const { convertSaveFile } = await import(`${src}scripts/save/convertSaveFile.ts`)
const { isNewerSaveVersion, currentSaveVersion } = await import(`${src}scripts/save/saveVersion.ts`)
const { importFromJSON } = await import(`${src}scripts/import/jsonImporter.ts`)
const { OPTIONS } = await import(`${src}generated/ctikz/options.ts`)

let passes = 0
const failures = []
const check = (condition, label) => (condition ? passes++ : failures.push(label))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const isKnown = (key) =>
	["/tikz/circuitikz/", "/tikz/"].some((path) => OPTIONS.handlers[path + key]) || Object.hasOwn(OPTIONS.params, key)

// --- Components and options of the releases
const saved = JSON.parse(readFileSync(new URL("./saved-options-0.1.json", import.meta.url), "utf8"))
const { LIBRARY } = await import(`${src}generated/ctikz/library.ts`)
const symbols = new Map(LIBRARY.map((symbol) => [symbol.id, symbol]))
// CircuiTikZ draws these like without the option, so the app doesn't offer them anymore and drops them
const NO_EFFECT = new Set(["pigfetebulk: solderdot"])
for (const [id, options] of Object.entries(saved)) {
	const symbol = symbols.get(id)
	check(symbol, `component ${id} exists`)
	const offered = [symbol?.options, symbol?.choices.map((choice) => choice.options)].flat(2)
	for (const [name, meaning] of Object.entries(options)) {
		// for the mixer, the app now has "box", which does the same in CircuiTikZ
		const expected = parseOption(id === "mixer" && meaning === "boxed" ? "box" : meaning)
		const option = legacyOption(id, name)
		if (NO_EFFECT.has(`${id}: ${name}`)) {
			check(option === null, `${id}: "${name}" is dropped`)
			continue
		}
		check(same(option, expected), `${id}: "${name}" is ${JSON.stringify(option)}, not ${JSON.stringify(expected)}`)
		check(isKnown(option[0]), `${id}: CircuiTikZ has no key "${option[0]}"`)
		check(
			offered.some((o) => same(parseOption(o.name), option)),
			`${id}: the app has no option for "${name}"`
		)
	}
}

// --- The options in files of the current version: each one has its own key and value
for (const [id, symbol] of symbols) {
	const choices = symbol.choices.map((c) => c.options)
	const options = [symbol.options, choices].flat(2).map((option) => parseOption(option.name))
	for (const option of options) {
		check(isKnown(option[0]), `${id}: CircuiTikZ has no key "${option[0]}"`)
	}
	check(new Set(options.map((o) => JSON.stringify(o))).size === options.length, `${id}: two options are the same`)
	// options which can be selected together must not overwrite each other
	const groups = [...symbol.options.map((o) => [o]), ...choices]
	const keys = groups.flatMap((group) => [...new Set(group.map((o) => parseOption(o.name)[0]))])
	check(new Set(keys).size === keys.length, `${id}: options share a key`)
}

// --- On/off options: "off" undoes "on", so an option can be set off against a global default
{
	const { offValue, switchedOption, OFF_KEYS } = await import(`${src}scripts/ctikz/optionSwitches.ts`)
	const { applyOptions } = await import(`${src}scripts/ctikz/optstore.ts`)
	const { DEFAULTS } = await import(`${src}generated/ctikz/components.ts`)
	// CircuiTikZ has no "off" for these, so they can't follow a global default
	const NO_OFF = [
		">",
		"add async SR",
		"anodedot",
		"box",
		"boxed",
		"circuitikz/>",
		"dashed",
		"dot on notQ",
		"en amp text A",
		"filament",
		"nixieanode",
		"nobase",
		"nogate",
		"nogrid",
		"photo",
	]
	const params = (options) => {
		const p = { ...DEFAULTS }
		const applied = applyOptions(p, options, OPTIONS, "/tikz/circuitikz")
		return applied.unknown.length === 0 ? p : null
	}
	const written = (key, value) => {
		const [k, v] = switchedOption(key, value)
		return v === true ? k : `${k}=${v}`
	}
	const flags = new Set()
	for (const symbol of symbols.values())
		for (const option of symbol.options)
			if (typeof parseOption(option.name)[1] === "boolean") flags.add(option.name)
	const used = new Set()
	for (const name of flags) {
		const off = offValue(name)
		if (off === undefined) {
			check(NO_OFF.includes(name), `"${name}" has no "off": add it to OFF_KEYS or NO_OFF`)
			continue
		}
		const [key, on] = parseOption(name)
		if (key in OFF_KEYS) used.add(key)
		const onOff = params(`${written(key, on)}, ${written(key, off)}`)
		check(onOff && same(onOff, DEFAULTS), `"${name}", then ${written(key, off)}: CircuiTikZ's defaults`)
		check(!same(params(written(key, on)), DEFAULTS), `"${name}" changes something`)
	}
	for (const key of Object.keys(OFF_KEYS)) check(used.has(key), `the pair "${key}" is offered by a component`)
	check(written("bodydiode", false) === "nobodydiode", "bodydiode: false is written as nobodydiode")
	check(written("tr circle", false) === "tr circle=false", "tr circle: false is written with =false")

	// what "default" means follows the global defaults
	const { isDefaultOption, circuitikzValue, documentOptions } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
	check(!isDefaultOption("node", "nmos", "bodydiode"), "the body diode is off by default")
	documentOptions.defaults = "bodydiode, tripoles/european not symbol=circle"
	check(isDefaultOption("node", "nmos", "bodydiode"), "a global default switches the body diode on")
	check(
		isDefaultOption("node", "european nand port", "circuitikz/tripoles/european not symbol=circle"),
		"a global default sets the not symbol"
	)
	check(
		circuitikzValue("node", "european nand port", "tripoles/european not symbol") === "triangle",
		"CircuiTikZ's own not symbol doesn't depend on the global defaults"
	)
	// a global style that declares a shape again swaps it, the component's own value wins
	const { prepareNode } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
	const upright = { rotation: 0, scaleX: 1, scaleY: 1 }
	documentOptions.defaults = "european xnor style=direct"
	check(
		prepareNode("european xnor port", [], null, upright)?.shape === "european xnor port direct",
		"a global shape swap"
	)
	check(
		prepareNode("european xnor port", ["circuitikz/european xnor style=default"], null, upright)?.shape ===
			"european xnor port",
		"the component's own style undoes a global shape swap"
	)
	documentOptions.defaults = ""
	check(circuitikzValue("path", "oscope", "bipoles/oscope/waveform") === "ramps", "CircuiTikZ's waveform")
	check(circuitikzValue("node", "hemt", "tripoles/hemt/source arrow") === 0, "CircuiTikZ's source arrow")

	// style choices: CircuiTikZ's value, derived from the handlers, is the one the drawing has
	const { STYLE_CHOICES, choiceValues, circuitikzChoiceValue } = await import(`${src}scripts/ctikz/styleChoices.ts`)
	for (const { key } of STYLE_CHOICES) {
		const values = choiceValues(key)
		check(values.length >= 2, `${key}: has values`, JSON.stringify(values))
		check(values.includes(circuitikzChoiceValue(key)), `${key}: CircuiTikZ's value is one of them`)
	}
	for (const [type, name, key] of [
		["node", "transformer", "quadpoles style"],
		["path", "empty thyristor", "thyristor style"],
		["node", "american or port", "american or shape"],
		["node", "american and port", "logic ports origin"],
	]) {
		check(
			circuitikzValue(type, name, key) === circuitikzChoiceValue(key),
			`${key}: the drawing of ${name} agrees`,
			`${circuitikzValue(type, name, key)} / ${circuitikzChoiceValue(key)}`
		)
	}

	// components keep their look when they come from other global defaults
	const { keepLook } = await import(`${src}scripts/ctikz/keepLook.ts`)
	const nmos = { type: "node", id: "nmos", position: { x: 0, y: 0 } }
	const resistor = {
		type: "path",
		id: "american resistor",
		points: [],
		voltage: { label: "u" },
		poles: { start: "ocirc" },
	}
	const generic = { type: "path", id: "generic", points: [], voltage: { label: "u" } }
	const kept = (components, source, target = {}) => keepLook(components, source, target)
	const optionsOf = (result) => result.components.map((c) => c.options ?? null)
	check(
		same(optionsOf(kept([nmos, resistor], { bodydiode: true })), [{ bodydiode: true }, null]),
		"the body diode, only the nmos"
	)
	check(
		same(optionsOf(kept([nmos], {}, { bodydiode: true })), [{ bodydiode: false }]),
		"against the target's default"
	)
	check(
		same(optionsOf(kept([{ ...nmos, options: { bodydiode: false } }], { bodydiode: true })), [
			{ bodydiode: false },
		]),
		"a value the component sets stays"
	)
	check(
		same(optionsOf(kept([resistor, nmos], { "resistors/scale": 2 })), [{ "resistors/scale": 2 }, null]),
		"a class key"
	)
	check(
		same(optionsOf(kept([resistor], {}, { "resistors/scale": 2 })), [{ "resistors/scale": 1 }]),
		"CircuiTikZ's class scale"
	)
	check(same(optionsOf(kept([resistor], { "nodes width": 0.1 })), [{ "nodes width": 0.1 }]), "a key of the poles")
	const shifted = kept([resistor, generic], {
		"voltage/shift": 1,
		"voltage/bump b": 3,
		"voltage": "american",
	}).components
	check(
		same(shifted[0].voltage, { label: "u", shift: 1, bump: 3, style: "american" }),
		"voltage fields",
		JSON.stringify(shifted[0].voltage)
	)
	check(
		same(shifted[1].voltage, { label: "u", shift: 1, style: "american" }),
		"an own bump stays",
		JSON.stringify(shifted[1].voltage)
	)
	const arrow = { "current arrow scale": 7 }
	const source = { type: "path", id: "american current source", points: [] }
	check(same(optionsOf(kept([source], arrow)), [arrow]), "the arrow that a symbol draws")
	check(same(optionsOf(kept([{ ...source, id: "qiprobe" }], arrow)), [arrow]), "the arrow of a probe")
	check(same(optionsOf(kept([{ ...resistor, voltage: undefined }], arrow)), [null]), "no arrow")
	check(same(kept([resistor], { "voltage dir": "EF" }).notKept, ["voltage dir"]), "voltage dir can't be kept")

	// which components another voltage convention changes, for the warning on paste
	const { countChangedByConvention } = await import(`${src}scripts/ctikz/voltageConvention.ts`)
	const path = (id, fields) => ({ type: "path", id, points: [], ...fields })
	const u = (fields) => ({ voltage: { label: "u", ...fields } })
	const i = (fields) => ({ current: { label: "i", ...fields } })
	for (const [label, component, to, expected] of [
		["a european voltage", path("american resistor", u()), "RP", 1],
		["the convention doesn't differ", path("american resistor", u()), "noold", 0],
		["an american voltage of a resistor is the same", path("american resistor", u({ style: "american" })), "RP", 0],
		["with a direction, its signs change", path("american resistor", u({ style: "american", dir: "<" })), "RP", 1],
		["a european voltage with a direction is the same", path("american resistor", u({ dir: "<" })), "RP", 0],
		["no voltage", path("american resistor"), "RP", 0],
		["the current of a resistor", path("american resistor", i()), "RP", 0],
		["the current of a voltage source", path("european voltage source", i()), "RP", 1],
		["its direction is set", path("european voltage source", i({ backwards: false, start: false })), "RP", 0],
		["open", path("open", u()), "RP", 1],
		["a node", nmos, "RP", 0],
		["in groups", { type: "group", components: [resistor, { type: "group", components: [resistor] }] }, "RP", 2],
	]) {
		const count = countChangedByConvention([component], "noold", to)
		check(count === expected, `voltage convention: ${label}, got ${count}`)
	}
	check(countChangedByConvention([resistor], "noold", "RP", "american") === 0, "voltage convention: global style")
	check(
		kept([nmos], { bodydiode: true }, { bodydiode: true }).components[0] === nmos,
		"nothing to do: the same objects"
	)
	const group = kept([{ type: "group", components: [nmos] }], { bodydiode: true }).components[0]
	check(same(group.components[0].options, { bodydiode: true }), "into groups")
	check(nmos.options === undefined, "the components given aren't changed")

	// numbers without exponents, TeX can't read them
	const { tikzOption } = await import(`${src}scripts/ctikz/optionSwitches.ts`)
	check(tikzOption("resistors/scale", 1e-7, false) === "resistors/scale=0.000000", "no exponent")

	// the components listed for a class key are the ones it changes
	const { classKeyComponents } = await import(`${src}scripts/ctikz/classKeys.ts`)
	const listed = classKeyComponents()
	check(listed.get("resistors/scale")?.always.includes("Wilkinson divider"), "a second class")
	check(listed.get("inductors/fill")?.always.length === 1, "only one inductor has a fill")
	check(!listed.has("batteries/fill"), "batteries have no fill")
	check(listed.get("diodes/scale")?.withOption.includes("NMOS"), "the body diode of a transistor")

	// the thickness of a symbol: its class key, and the value while it follows the defaults
	const { symbolThickness, thicknessKey } = await import(`${src}scripts/ctikz/classKeys.ts`)
	const { LIBRARY: library } = await import(`${src}generated/ctikz/library.ts`)
	for (const { type, id, name } of library) {
		const inDialog = [...listed].find(
			([key, { always }]) => key === thicknessKey(type, id) && always.includes(name)
		)
		check(!thicknessKey(type, id) || inDialog, `${id}: thickness as in the global defaults dialog`)
	}
	check(library.filter(({ type, id }) => !thicknessKey(type, id)).length === 45, "components without a thickness")
	for (const [defaults, type, id, expected] of [
		["", "path", "american resistor", 2],
		["resistors/thickness=3.5", "path", "american resistor", 3.5],
		["bipoles/thickness=3, tripoles/thickness=4", "path", "american resistor", 3],
		["bipoles/thickness=3, tripoles/thickness=4", "node", "npn", 4],
		["bipoles/thickness=3, tripoles/thickness=4, transistors/thickness=1", "node", "npn", 1],
		["bipoles/thickness=3", "node", "ground", 2],
	]) {
		documentOptions.defaults = defaults
		const thickness = symbolThickness(type, id)
		check(thickness === expected, `thickness of ${id} with "${defaults}"`, String(thickness))
	}
	documentOptions.defaults = ""

	// everything that has the plain line width follows it, e.g. the leads of a transistor and the poles
	const { drawNode, drawPathSymbol, drawPole } = await import(`${src}scripts/ctikz/nodeDrawing.ts`)
	const widths = (drawing) => new Set(drawing.ops.filter((op) => op.op === "use" && op.stroke).map((op) => op.lw))
	const onPath = { direction: 0, mirror: false, invert: false, scale: 1, voltageConvention: "noold" }
	for (const [name, draw] of [
		["npn", (lineWidth) => drawNode("npn", [], null, { rotation: 0, scaleX: 1, scaleY: 1 }, lineWidth)],
		["ground", (lineWidth) => drawNode("ground", [], null, { rotation: 0, scaleX: 1, scaleY: 1 }, lineWidth)],
		["ocirc", (lineWidth) => drawPole("ocirc", null, 1, "", lineWidth)],
		["resistor", (lineWidth) => drawPathSymbol("american resistor", [], null, { ...onPath, lineWidth })],
	]) {
		const [thin, thick] = [draw(0.4), draw(2)].map((drawing) => [...widths(drawing)])
		check(
			thin.length > 0 && thin.every((width, i) => Math.abs(width * 5 - thick[i]) < 1e-9),
			`${name}: all lines follow the line width`,
			`${thin} / ${thick}`
		)
	}

	// arcs behind a triangle: only what is visible belongs to the box
	const { measure } = await import(`${src}scripts/ctikz/svg.ts`)
	const { x1, y1, x2, y2 } = measure(drawNode("waves", [], null).ops).bounds
	const tight = [-14.5, -22.8, 26.5, 22.8].every((edge, i) => Math.abs(edge - [x1, y1, x2, y2][i]) < 0.5)
	check(tight, "the box of the waves is tight", [x1, y1, x2, y2].join())

	// the dialog saves colors in xcolor's form, the drawing reads it
	const { toRgb } = await import(`${src}scripts/ctikz/color.ts`)
	check(same(toRgb("rgb,255:red,255;green,0;blue,51", [0, 0, 0]), [1, 0, 0.2]), "xcolor's rgb,255 form")
	check(same(toRgb("{rgb,255:red,0;green,255;blue,0}", [0, 0, 0]), [0, 1, 0]), "xcolor's rgb,255 form in braces")
}

// --- Conversion of version 0.1
const points = [
	{ x: 0, y: 0 },
	{ x: 80, y: 0 },
]
const converted = (component) =>
	convertSaveFile({ version: "0.1", tikzSettings: {}, components: [component] }).components[0]
for (const [old, expected] of [
	[
		{ type: "node", id: "pigfetebulk", options: ["bodydiode", "solderdot"] },
		{ type: "node", id: "pigfetebulk", options: { bodydiode: true } },
	],
	[
		{ type: "node", id: "nigfetebulk", options: ["solderdot"] },
		{ type: "node", id: "nigfetebulk", options: { solderdot: true } },
	],
	[
		{ type: "node", id: "nmos", options: ["bodydiode"], bodyDiodeSolid: true, scale: { x: -1, y: 1 } },
		{ type: "node", id: "nmos", options: { "bodydiode": true, "diode/full": true }, scale: { x: -1, y: 1 } },
	],
	[
		{ type: "node", id: "nmos", bodyDiodeSolid: true },
		{ type: "node", id: "nmos", options: { "diode/full": true } },
	],
	[
		{ type: "node", id: "hemt", options: ["source arrow reversed"] },
		{ type: "node", id: "hemt", options: { "tripoles/hemt/source arrow": -1 } },
	],
	[
		{ type: "path", id: "sparkgap", points, scale: { x: -1.5, y: 1.5 }, options: ["circle"] },
		{ type: "path", id: "sparkgap", points, scale: 1.5, options: { "sparkgap/circle": true }, invert: true },
	],
	[
		{ type: "path", id: "oscope", points, scale: { x: 1, y: -1 }, options: ["lissajous"] },
		{ type: "path", id: "oscope", points, options: { "bipoles/oscope/waveform": "lissajous" }, mirror: true },
	],
	[
		{ type: "short", points, scale: 2 },
		{ type: "path", points, scale: 2, id: "short" },
	],
	[
		{ type: "open", points, voltage: { label: "u" } },
		{ type: "path", points, voltage: { label: "$u$" }, id: "open" },
	],
	// labels were formulas without the $ signs, also those with a text in them
	[
		{ type: "group", components: [{ type: "ellipse", label: { value: "\\text{a $x$}", color: "#ff0000" } }] },
		{ type: "group", components: [{ type: "ellipse", label: { value: "$\\text{a $x$}$", color: "#ff0000" } }] },
	],
	[
		{ type: "path", id: "R", points, label: { value: "$R$" }, current: { label: "i", dist: 0.3 } },
		{ type: "path", id: "R", points, label: { value: "$R$" }, current: { label: "$i$", dist: 0.3 } },
	],
	[
		{ type: "group", components: [{ type: "group", components: [{ type: "short", points }] }] },
		{ type: "group", components: [{ type: "group", components: [{ type: "path", points, id: "short" }] }] },
	],
	[
		{ type: "rect", text: { text: "a", align: 1, justify: 0 } },
		{ type: "rect", text: { text: "a", align: "center", justify: "center" } },
	],
	[
		{ type: "rect", text: { text: "a", align: 3 } },
		{ type: "rect", text: { text: "a", align: "justify" } },
	],
	[
		{ type: "wire", points, directions: ["-|"] },
		{ type: "wire", points, directions: ["-|"] },
	],
	[
		{ type: "something", a: 1 },
		{ type: "something", a: 1 },
	],
]) {
	const before = JSON.stringify(old)
	const result = converted(old)
	check(same(result, expected), `${before} is converted to ${JSON.stringify(result)}`)
	check(JSON.stringify(old) === before, `${before} is not changed by the conversion`)
	check(same(converted(result), result), `${before}: a second conversion changes nothing`)
}
{
	const old = { version: "0.1", tikzSettings: { voltages: "american" }, baseFontSize: "12", components: [] }
	const file = convertSaveFile(old)
	const expected = {
		version: currentSaveVersion,
		settings: { baseFontSize: 12 },
		defaults: { voltage: "american" },
		components: [],
	}
	const fields = (o) =>
		Object.keys(o)
			.sort()
			.map((key) => [key, o[key]])
	check(same(fields(file), fields(expected)), `the file is converted to ${JSON.stringify(file)}`)
	check(!("tikzSettings" in file), "the old settings field is gone")
	check(convertSaveFile(file) === file, "a current file is not converted")
	const imported = importFromJSON(JSON.stringify(old))
	check(
		same(imported.settings, expected.settings) &&
			same(imported.defaults, expected.defaults) &&
			imported.baseFontSize === 12,
		"settings, global defaults and font size of an old file are imported"
	)
}
// The settings which are global defaults now, in files of version 2 from before the release
for (const [settings, defaults, expectedSettings, expectedDefaults] of [
	[
		{ voltages: "raised", voltageConvention: "RP", labelOrientation: "rotate", other: 1 },
		undefined,
		{ other: 1 },
		{ "voltage": "raised", "voltage dir": "RP", "label/align": "rotate" },
	],
	// a value in defaults wins
	[
		{ voltages: "raised" },
		{ "voltage": "american", "resistors/scale": 2 },
		{},
		{ "voltage": "american", "resistors/scale": 2 },
	],
	[{ baseFontSize: 11 }, { "label/align": "straight" }, { baseFontSize: 11 }, { "label/align": "straight" }],
]) {
	const file = { version: currentSaveVersion, settings, ...(defaults ? { defaults } : {}), components: [] }
	const before = JSON.stringify(file)
	const result = convertSaveFile(file)
	check(
		same(result.settings, expectedSettings) && same(result.defaults, expectedDefaults),
		`${before} is converted to ${JSON.stringify(result)}`
	)
	check(JSON.stringify(file) === before, `${before} is not changed by the conversion`)
	check(same(convertSaveFile(result), result), `${before}: a second conversion changes nothing`)
}
for (const [defaults, code] of [
	[{ voltage: "american" }, []],
	[["voltage=american"], ["warning schema-defaults"]],
	["voltage=american", ["warning schema-defaults"]],
]) {
	const result = importFromJSON(
		JSON.stringify({ version: currentSaveVersion, defaults, components: [{ type: "wire" }] })
	)
	check(
		same(
			result.diagnostics.map((d) => `${d.severity} ${d.code}`),
			code
		) && same(result.defaults, code.length ? undefined : defaults),
		`defaults ${JSON.stringify(defaults)}: ${JSON.stringify(result.defaults)}, messages ${code}`
	)
}

// --- Versions
const load = (data) => importFromJSON(JSON.stringify(data))
const wire = { type: "wire" }
const codes = (result) => result.diagnostics.map((d) => `${d.severity} ${d.code}`)
check(same(codes(load({ version: currentSaveVersion, components: [wire] })), []), "a current file has no messages")
for (const [data, code] of [
	[[wire], "legacy-format"],
	[[], "legacy-format"],
	[{ version: 99, components: [wire] }, "newer-version"],
	[{ version: "99.1", components: [wire] }, "newer-version"],
	[{ version: 99 }, "newer-version"],
]) {
	const result = load(data)
	check(
		!result.success && result.components.length === 0 && same(codes(result), [`error ${code}`]),
		`${JSON.stringify(data)} is refused with ${code}, got ${codes(result)}`
	)
}
check(load({ components: [wire] }).components.length === 1, "a file without version, but with components, is read")
check(!isNewerSaveVersion(undefined) && !isNewerSaveVersion(currentSaveVersion), "only newer versions are newer")

// --- Names that are already taken
const { makeNamesUnique, removeNames } = await import(`${src}scripts/save/uniqueNames.ts`)
const named = (...names) => names.map((name) => (Array.isArray(name) ? { components: named(...name) } : { name }))
for (const [names, taken, expected, count] of [
	[["A", "B"], [], ["A", "B"], 0],
	[["A", "B"], ["A"], ["A_2", "B"], 1],
	[["A", "A", "A"], [], ["A", "A_2", "A_3"], 2],
	// also in groups
	[["A", ["A", ["A"]]], ["A"], ["A_2", ["A_3", ["A_4"]]], 3],
	// not the new name of another component or of one that comes later
	[["A", "A_2"], ["A"], ["A_3", "A_2"], 1],
	[["A"], ["A", "A_2"], ["A_3"], 1],
	[[undefined, undefined, "", ""], ["A"], [undefined, undefined, "", ""], 0],
]) {
	const components = named(...names)
	const before = JSON.stringify(components)
	const result = makeNamesUnique(components, taken)
	const label = `names ${JSON.stringify(names)} with ${JSON.stringify(taken)} taken`
	check(same(result.components, named(...expected)), `${label} gives ${JSON.stringify(result.components)}`)
	check(result.renamed.length === count, `${label}: ${JSON.stringify(result.renamed)} renamed`)
	check(JSON.stringify(components) === before, `${label}: the source is not changed`)
}
const copied = { name: "G", components: [{ name: "A", id: "x" }, { components: [{ name: "B" }] }] }
removeNames(copied)
check(same(copied, { components: [{ id: "x" }, { components: [{}] }] }), "a copy has no names, also in groups")

for (const failure of failures) console.log(`  ✗ ${failure}`)
console.log(`${passes} passed, ${failures.length} failed`)
if (failures.length > 0) process.exit(1)
