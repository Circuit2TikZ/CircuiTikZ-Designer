// usage: node src/app.ts
// Generates the drawing code of the app's components (tools/symbol-convert/nodes.jsonc and paths.jsonc) with all
// options free: src/generated/ctikz/components.ts, and the handlers of the options in options.ts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { join } from "node:path"
import type { OptionHandler, OptionTable } from "../../../src/scripts/ctikz/optstore.ts"
import { generate, header, type ComponentCode } from "./codegen.ts"
import { CTIKZ_DIR, ctikzVersion, load } from "./load.ts"
import { analyzeOptions } from "./options.ts"
import { toksToString } from "./tex/tokens.ts"
import { transpile } from "./transpile.ts"
import { typeset } from "./typeset.ts"
import type { TypesetText } from "../../../src/scripts/ctikz/texts.ts"

const root = join(import.meta.dirname, "../../..")
const RUNTIME = "../../scripts/ctikz"

interface Option {
	name: string
	enumOptions?: Option[]
}
interface Entry {
	requiredTikzOptions?: string[]
	options?: Option[]
}
const readJsonc = (file: string) =>
	JSON.parse(
		// comments (the files have no "//" inside strings) and trailing commas
		readFileSync(join(root, "tools/symbol-convert", file), "utf8")
			.replace(/\/\/.*$/gm, "")
			.replace(/,(\s*[}\]])/g, "$1")
	)
const { nodes } = readJsonc("nodes.jsonc") as { nodes: (Entry & { name: string })[] }
const { paths } = readJsonc("paths.jsonc") as { paths: (Entry & { drawName: string })[] }

const { params, handlers }: OptionTable = analyzeOptions()
const { shapes, e: engine } = load()
const names = new Set<string>()
for (const { name } of nodes) {
	if (shapes.shapes.has(name)) {
		names.add(name)
		continue
	}
	// a TikZ style over a shape (`GaN hemt` is `hemt` with options)
	const base = handlers[`/tikz/${name}`]?.tikz?.[0].replace(/^\/tikz\//, "")
	if (base && shapes.shapes.has(base)) names.add(base)
	else console.log(`no shape for ${name}`)
}
for (const { drawName } of paths) {
	const shape = handlers[`/tikz/${drawName}`]?.path
	if (shape) names.add(shape)
	else console.log(`no shape for ${drawName}`)
}
// not in the component list: the path components "open" and "short", and the arrow of voltages and currents
for (const shape of ["openshape", "shortshape", "currarrow"]) names.add(shape)

const components: ComponentCode[] = []
for (const shape of names)
	try {
		components.push(...transpile([{ shape, keys: "all" }]).components)
	} catch (err) {
		// the app draws these with symbols.svg
		console.log(`${shape}: ${(err as Error).message.slice(0, 100)}`)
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
// what annotations.ts reads
for (const k of Object.keys(params))
	if (/^bipole\/is (voltage|current|voltageoutsideofsymbol)$|^voltage\/|^current\/distance$/.test(k)) used.add(k)
const pick = (all: Record<string, OptionHandler>): Record<string, OptionHandler> =>
	Object.fromEntries(
		Object.entries(all).flatMap(([key, h]) => {
			const set = h.set && Object.fromEntries(Object.entries(h.set).filter(([k]) => used.has(k)))
			const restyle = h.restyle && pick(h.restyle)
			// what a handler changes beyond the parameters stays (the app then uses symbols.svg)
			const keep = h.tikz || h.other || h.shapes || h.choice || (h.flag && used.has(h.flag))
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
	].join("\n")
)

// The texts in the symbols, typeset with LaTeX. The generated code, with each option on its own, tells which there are.
const writeTexts = (table: Record<string, TypesetText>) =>
	write(
		"texts.ts",
		[
			...header(version),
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
const { SIGNS } = await import("../../../src/scripts/ctikz/annotations.ts")
const { textsOf } = await import("../../../src/scripts/ctikz/nodeDrawing.ts")
const texts = new Set<string>(Object.values(SIGNS))
const entries = [
	...nodes.map((n) => ({ ...n, type: "node" as const })),
	...paths.map((p) => ({ ...p, type: "path" as const, name: p.drawName })),
]
for (const entry of entries) {
	const required = entry.requiredTikzOptions ?? []
	const options = (entry.options ?? []).flatMap((o) => (o.enumOptions ?? [o]).map((x) => x.name))
	for (const list of [[], ...options.map((o) => [o])])
		try {
			for (const text of textsOf(entry.type, entry.name, [...required, ...list])) texts.add(text)
		} catch (err) {
			console.log(`${entry.name} [${list}]: ${(err as Error).message.slice(0, 100)}`)
		}
}
writeTexts(typeset([...texts].sort()))
console.log(`${texts.size} texts`)
