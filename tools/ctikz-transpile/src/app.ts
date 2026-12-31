// usage: node src/app.ts
// Generates src/generated/ctikz: the drawing code of the app's components with all options free (components.ts), the handlers
// of the options (options.ts), the component list (library.ts, see src/library.ts) and the texts in the symbols (texts.ts).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { join } from "node:path"
import type { OptionHandler, OptionTable } from "../../../src/scripts/ctikz/optstore.ts"
import { generate, header, type ComponentCode } from "./codegen.ts"
import { ctikzVersion, load } from "./load.ts"
import { CTIKZ_DIR } from "./source.ts"
import { buildLibrary, libraryCode, listComponents, listPresets } from "./library.ts"
import { analyzeOptions } from "./options.ts"
import { toksToString } from "./tex/tokens.ts"
import { transpile } from "./transpile.ts"
import { typeset } from "./typeset.ts"
import type { TypesetText } from "../../../src/scripts/ctikz/texts.ts"

const root = join(import.meta.dirname, "../../..")
const RUNTIME = "../../scripts/ctikz"

const listed = listComponents()
const nodes = listed.filter((c) => c.type === "node").map((c) => c.id)
const paths = listed.filter((c) => c.type === "path").map((c) => c.id)

const { params, handlers }: OptionTable = analyzeOptions()
const { shapes, e: engine } = load()
const names = new Set<string>()
for (const name of nodes) {
	if (shapes.shapes.has(name)) {
		names.add(name)
		continue
	}
	// a TikZ style over a shape (`GaN hemt` is `hemt` with options)
	const base = handlers[`/tikz/${name}`]?.tikz?.[0].replace(/^\/tikz\//, "")
	if (base && shapes.shapes.has(base)) names.add(base)
	else console.log(`no shape for ${name}`)
}
for (const name of paths) {
	const shape = handlers[`/tikz/${name}`]?.path
	if (!shape) console.log(`no shape for ${name}`)
	else if (shapes.shapes.has(shape)) names.add(shape)
	// `inline not` is a `not port`: a style for the shape of each port style
	else
		for (const table of [handlers, ...Object.values(handlers).map((h) => h.restyle ?? {})]) {
			const styled = table[`/tikz/${shape}`]?.tikz?.[0].replace(/^\/tikz\/shape=/, "")
			if (styled) names.add(styled)
		}
}
// not in the component list: the path components "open" and "short", and the arrow of voltages and currents
for (const shape of ["openshape", "shortshape", "currarrow"]) names.add(shape)

const components: ComponentCode[] = []
// in the order of their declaration, so the order of the library doesn't matter for the file
for (const shape of shapes.shapes.keys()) {
	if (!names.has(shape)) continue
	try {
		components.push(...transpile([{ shape, keys: "all" }]).components)
	} catch (err) {
		// the app can't draw these
		console.log(`${shape}: ${(err as Error).message.slice(0, 100)}`)
	}
}

// Options that declare a shape again, with other code: each gets its own generated shape
const REDECLARED = [
	{ shape: "european xnor port", key: "european xnor style", value: "default", as: "european xnor port" },
	{ shape: "european xnor port", key: "european xnor style", value: "direct", as: "european xnor port direct" },
]
for (const { shape, key, value, as } of REDECLARED) {
	handlers[`/tikz/circuitikz/${key}/${value}`] = { shapes: { [shape]: as } }
	if (as === shape) continue
	const [c] = transpile([{ shape, keys: "all", setup: `${key}=${value}` }]).components
	components.push({ ...c, name: as, source: `\\ctikzset{${key}=${value}}` })
}

// only the options of these shapes
const used = new Set(components.flatMap((c) => Object.keys(c.params)))
// what annotations.ts reads (label/align as the alignment of labels, also a global default)
for (const k of Object.keys(params))
	if (/^bipole\/is (voltage|current|voltageoutsideofsymbol)$|^voltage\/|^current\/distance$|^label\/align$/.test(k))
		used.add(k)
const pick = (all: Record<string, OptionHandler>): Record<string, OptionHandler> =>
	Object.fromEntries(
		Object.entries(all).flatMap(([key, h]) => {
			const set = h.set && Object.fromEntries(Object.entries(h.set).filter(([k]) => used.has(k)))
			const restyle = h.restyle && pick(h.restyle)
			// what a handler changes beyond the parameters stays (the app can't draw a component with it)
			const keep = h.tikz || h.other || h.shapes || h.choice || h.list || (h.flag && used.has(h.flag))
			const some = (x?: object) => x && Object.keys(x).length > 0
			return keep || some(set) || some(restyle) ?
					[[key, { ...h, ...(set ? { set } : {}), ...(restyle ? { restyle } : {}) }]]
				:	[]
		})
	)
// computed values can read parameters that no shape reads: keep all kinds
const table = { params, handlers: pick(handlers) }

// The settings of the annotations (voltage, current, label), which no shape reads: the global ones and those of each
// kind of path component. The kind is the name of the shape without the ending.
const annotationSettings: Record<string, number> = {}
const kindsOfPaths = [...names].filter((n) => n.endsWith("shape")).map((n) => n.slice(0, -"shape".length))
const isAnnotationSetting = (key: string) =>
	/^(voltage\/[^/]+|current\/distance|current arrow scale)$/.test(key) ||
	kindsOfPaths.some((kind) => key === `bipoles/${kind}/height` || key.startsWith(`bipoles/${kind}/voltage/`))
const addSetting = (key: string, value: string) => {
	if (isAnnotationSetting(key) && value.trim() !== "" && Number.isFinite(Number(value)))
		annotationSettings[key] = Number(value)
}
for (const name of engine.st.meanings.keys()) {
	const m = engine.meaning(name)
	if (name.startsWith("pgfk@/tikz/circuitikz/") && m?.t === "macro")
		addSetting(name.slice("pgfk@/tikz/circuitikz/".length), toksToString(m.body))
}
// the engine doesn't load this file, but its settings win since circuitikz.sty loads it last
const voltageFile = readFileSync(join(CTIKZ_DIR, "pgfcircvoltage.tex"), "utf8").replace(/(^|[^\\])%.*$/gm, "$1")
for (const [, key, value] of voltageFile.matchAll(/\\ctikzset\{([^{}]+)\/\.initial=([^{}]+)\}/g)) addSetting(key, value)

// The class of a shape: its saved macro \ctikzclass, the last one wins. Undefined for shapes without a class.
const classOf = (shape: string) => {
	const saved = shapes.shapes
		.get(shape)
		?.saved.filter((s) => s.kind === "macro" && s.cs.k === "cs" && s.cs.name === "ctikzclass")
	const name =
		saved?.length && /\\edef\s*\\ctikzclass\s*\{([^{}]+)\}/.exec(toksToString(saved[saved.length - 1].code))?.[1]
	if (!name && saved?.length) console.log(`the class of ${shape} isn't known`)
	return name || undefined
}
// of each generated shape, e.g. `resistors` for `resistors/scale`. A redeclared shape has the class of the one it redeclares.
const shapeClasses: Record<string, string> = {}
const redeclares = new Map(REDECLARED.map(({ shape, as }) => [as, shape]))
for (const c of components) {
	const name = classOf(redeclares.get(c.name) ?? c.name)
	if (name) shapeClasses[c.name] = name
}

const out = join(root, "src/generated/ctikz")
mkdirSync(out, { recursive: true })
const version = ctikzVersion()
const write = (file: string, code: string) => {
	writeFileSync(join(out, file), code)
	console.log(
		`${file}: ${(code.length / 1024).toFixed(0)} KiB (${(gzipSync(code).length / 1024).toFixed(0)} KiB gzipped)`
	)
}
write("components.ts", generate(components, version, `${RUNTIME}/runtime.ts`))
write(
	"options.ts",
	[
		...header(version),
		`import type { OptionTable } from "${RUNTIME}/optstore.ts"`,
		"",
		// one handler per line, for readable diffs
		"export const OPTIONS: OptionTable = {",
		`\tparams: ${JSON.stringify(table.params)},`,
		"\thandlers: {",
		...Object.entries(table.handlers).map(([k, h]) => `\t\t${JSON.stringify(k)}: ${JSON.stringify(h)},`),
		"\t},",
		"}",
		"",
		"/** The defaults of the settings for voltages, currents and labels */",
		`export const ANNOTATION_SETTINGS: Record<string, number> = ${JSON.stringify(annotationSettings)}`,
		"",
		"/** The classes of the generated shapes, e.g. `transistors` for `nmos`. Shapes without a class are missing. */",
		`export const SHAPE_CLASSES: Record<string, string> = ${JSON.stringify(shapeClasses)}`,
		"",
	].join("\n")
)

// The texts in the symbols, typeset with LaTeX. The generated code, with each option on its own, tells which there are.
const writeTexts = (table: Record<string, TypesetText>) =>
	write(
		"texts.ts",
		[
			...header(version),
			"// The outlines are those of the Computer Modern fonts, copyright (c) 1997, 2009 American Mathematical Society,",
			"// SIL Open Font License 1.1.",
			`import type { TypesetText } from "${RUNTIME}/texts.ts"`,
			"",
			"/** The texts in the symbols by their LaTeX code: the box in pt and the outlines, typeset with Computer Modern */",
			"export const TEXTS: Record<string, TypesetText> = {",
			...Object.entries(table).map(([k, v]) => `\t${JSON.stringify(k)}: ${JSON.stringify(v)},`),
			"}",
			"",
		].join("\n")
	)
// nodeDrawing.ts imports the table
writeTexts({})
const library = await buildLibrary()
write("library.ts", libraryCode(library))
const { SIGNS } = await import("../../../src/scripts/ctikz/annotations.ts")
const { textsOf } = await import("../../../src/scripts/ctikz/nodeDrawing.ts")
const texts = new Set<string>(Object.values(SIGNS))
for (const { type, id, options, choices } of library) {
	const names = [...options, ...choices.flatMap((choice) => choice.options)].map((option) => option.name)
	for (const list of [[], ...names.map((name) => [name])])
		try {
			for (const text of textsOf(type, id, list)) texts.add(text)
		} catch (err) {
			console.log(`${id} [${list}]: ${(err as Error).message.slice(0, 100)}`)
		}
}
const { presetOptions } = await import("../../../src/scripts/ctikz/library.ts")
for (const { id, options } of listPresets()) {
	const component = library.find((component) => component.id === id)!
	for (const text of textsOf(component.type, id, presetOptions(component, options))) texts.add(text)
}
// The numbers of the pins: the app composes the larger ones from the digits. It gets the width of a digit from the "10".
for (const text of [...texts]) {
	const [, before, after] = /^(.*\\relax )\d+(\\space ?)$/.exec(text) ?? []
	if (before !== undefined) for (let n = 0; n <= 10; n++) texts.add(before + n + after)
}
writeTexts(typeset([...texts].sort()))
console.log(`${texts.size} texts`)
