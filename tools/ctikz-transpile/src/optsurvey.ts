import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { generate } from "./codegen.ts"
import { ctikzVersion, load } from "./load.ts"
import { analyzeOptions } from "./options.ts"
import { applyOptions, type OptionTable } from "../../../src/scripts/ctikz/optstore.ts"
import { compare, runGenerated, runOracle, type Case } from "./oracle.ts"
import { Runtime } from "../../../src/scripts/ctikz/runtime.ts"
import { transpile } from "./transpile.ts"
import type { ComponentCode } from "./codegen.ts"

// Survey of the option handlers: for each shape (all options free), every option that changes
// one of its parameters is given alone as a node option, `\node[shape=…, <option>]`, and LaTeX's
// drawing is compared with the generated code run on applyOptions(defaults, option).
//   SHAPES=a,b   the shapes (default: a sample; "all" for every shape)
//   OUT_DIR      output directory (as survey.ts)

const SAMPLE = [
	"resistorshape",
	"cuteinductorshape",
	"genericshape",
	"nmos",
	"pmos",
	"nfet",
	"nigfete",
	"op amp",
	"fd op amp",
	"ieeestd and port",
	"american and port",
	"european and port",
	"vsourceshape",
	"isourceshape",
	"ocirc",
	"ground",
	"dipchip",
	"emptydiodeshape",
	"capacitorshape",
	"spdt",
	"rotaryswitch",
	"bare7seg",
	"triode",
	"npn",
	"tjumpershape",
]
const here = dirname(fileURLToPath(import.meta.url))
const names =
	process.env.SHAPES === "all" ? [...load().shapes.shapes.keys()]
	: process.env.SHAPES ? process.env.SHAPES.split(",")
	: SAMPLE
const { params, handlers } = analyzeOptions()
const table: OptionTable = { params, handlers }

const components: ComponentCode[] = []
for (const shape of names)
	try {
		components.push(...transpile([{ shape, keys: "all" }]).components)
	} catch (err) {
		console.log(`${shape}: does not transpile: ${String((err as Error).message).slice(0, 100)}`)
	}

/** a value to test a key that takes one: the parameter's default, changed */
function valueFor(param: string, def: unknown, domain?: string[]): string | undefined {
	if (typeof def === "number") {
		const v = Number.isInteger(def) ? def + 1 : Math.round(def * 1.25 * 1e4) / 1e4
		return table.params[param] === "length" ? `${v}pt` : String(v)
	}
	if (typeof def === "string" && domain && domain.length > 1) return domain[1]
	if (typeof def === "string") {
		// text options: a value of the kind the shape expects
		if (/fill$|color$/.test(param)) return "red"
		if (param.endsWith("/dash")) return "{2pt}{1pt}"
		if (param === "transistor circle/partial borders") return "1201"
		if (param === "tubes/partial borders") return "120120"
		if (param === "seven seg/bits") return "1011011"
		if (/draw only (\w+ )?pins$/.test(param)) return "1, 3-4"
		if (param === "tjumper connections") return "S1"
	}
	return undefined
}

const cases: (Case & { applied: Record<string, unknown> })[] = []
let skipped = 0
for (const c of components) {
	const mine = new Set(Object.keys(c.params))
	for (const [full, h] of Object.entries(handlers)) {
		if (h.choice || h.other || h.tikz) continue
		const touched = h.flag ? [h.flag] : Object.keys(h.set ?? {})
		if (!touched.some((k) => mine.has(k))) continue
		// relative to /tikz, as in a node's options
		let opt = full.startsWith("/tikz/circuitikz/") ? `circuitikz/${full.slice(17)}` : full.slice(6)
		if (h.flag) opt += c.params[h.flag] ? "=false" : "=true"
		else {
			const takes = Object.entries(h.set ?? {}).find(
				([, t]) =>
					(typeof t === "string" && t.includes("#1")) ||
					(typeof t === "object" && JSON.stringify(t).includes("@value"))
			)
			if (takes) {
				const v = valueFor(takes[0], c.params[takes[0]], c.domains?.[takes[0]])
				if (v === undefined) {
					skipped++
					continue
				}
				opt += `={${v}}`
			}
		}
		const applied: Record<string, unknown> = { ...c.params }
		try {
			applyOptions(applied, opt, table)
		} catch (err) {
			console.log(`${c.name} [${opt}]: ${(err as Error).message}`)
			continue
		}
		cases.push({
			shape: c.name,
			params: c.params,
			defaults: c.params,
			flagKeys: c.flagKeys,
			lengthKeys: c.lengthKeys,
			anchors: [...c.anchors.keys()],
			options: opt,
			applied,
		})
	}
}
console.log(`${components.length} shapes, ${cases.length} option cases (${skipped} skipped: no test value)`)

const outDir = process.env.OUT_DIR ?? join(here, "../out")
mkdirSync(outDir, { recursive: true })
const file = join(outDir, "optsurvey.ts")
writeFileSync(file, generate(components, ctikzVersion()))
const gen = (await import(pathToFileURL(file).href)) as Record<string, unknown>
const traces = runOracle(cases)
const fails = new Map<string, string[]>()
let pass = 0
cases.forEach((c, i) => {
	const id = c.shape.replace(/[^A-Za-z0-9]/g, "_")
	let diff: string | undefined
	if (traces[i].error) diff = `LaTeX error: ${traces[i].error}`
	else
		try {
			diff = compare(traces[i].ops, runGenerated(gen[`${id}_draw`] as never, c.applied as never))
			for (const a of c.anchors ?? []) {
				const want = traces[i].anchors.get(a)
				const got = (gen[`${id}_anchor`] as (rt: Runtime, p: unknown, n: string) => { x: number; y: number })(
					new Runtime(),
					c.applied,
					a
				)
				if (want && (Math.abs(want.x - got.x) > 0.01 || Math.abs(want.y - got.y) > 0.01)) diff ??= `anchor ${a}`
			}
		} catch (err) {
			diff = `runtime: ${(err as Error).message}`
		}
	if (diff) {
		const k = diff.replace(/[-\d.]+/g, "#").slice(0, 80)
		fails.set(k, [...(fails.get(k) ?? []), `${c.shape} [${c.options}]`])
	} else pass++
})
console.log(`${pass}/${cases.length} option cases match LaTeX`)
for (const [msg, list] of [...fails].sort((a, b) => b[1].length - a[1].length))
	console.log(`  ${list.length} × ${msg}: ${list.slice(0, 5).join(", ")}${list.length > 5 ? ", …" : ""}`)
