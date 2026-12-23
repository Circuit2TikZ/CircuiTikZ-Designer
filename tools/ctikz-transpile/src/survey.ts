import { mkdirSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { ctikzVersion, load } from "./load.ts"
import { TEXT_KEYS, transpile, type ComponentSpec } from "./transpile.ts"
import { generate, schema, type ComponentCode } from "./codegen.ts"
import { DIRECTION, OUTER } from "./ir.ts"
import { compare, runGenerated, turnPoint, runOracle, type Case } from "./oracle.ts"
import { Runtime } from "../../../src/scripts/ctikz/runtime.ts"

// Survey: transpile every loaded shape and compare all of them with LaTeX.
//   FREE=all     every numeric or length option is a parameter (default: only length and line width)
//   VARIANTS=n   also compare n random variations of the defaults per shape

const here = dirname(fileURLToPath(import.meta.url))
const { shapes } = load()
// SHAPES=a,b,c limits the survey to these shapes
const names = process.env.SHAPES ? process.env.SHAPES.split(",") : [...shapes.shapes.keys()]
const KEYS: ComponentSpec["keys"] = process.env.FREE === "all" ? "all" : []
const VARIANTS = Number(process.env.VARIANTS ?? 0)
const components: ComponentCode[] = []
const times: number[] = []
const errors = new Map<string, string[]>()
for (const shape of names) {
	try {
		const t0 = performance.now()
		components.push(...transpile([{ shape, keys: KEYS }]).components)
		times.push(performance.now() - t0)
	} catch (err) {
		const msg = String((err as Error).message)
			.replace(/ at [^ ]+:\d+.*$/, "")
			.replace(/\(in ".*/, "")
			.slice(0, 100)
		errors.set(msg, [...(errors.get(msg) ?? []), shape])
	}
}
console.log(`${components.length}/${names.length} shapes transpile`)
for (const [msg, list] of [...errors].sort((a, b) => b[1].length - a[1].length))
	console.log(`  ${list.length} × ${msg}: ${list.slice(0, 6).join(", ")}${list.length > 6 ? ", …" : ""}`)

// options fixed at their defaults (all-free mode), by reason; DETAIL=1 lists them per shape
const whys = new Map<string, Set<string>>()
for (const c of components)
	for (const [k, w] of Object.entries(c.fixedWhy ?? {})) {
		const r = w === "build time" ? w : `after "${w.replace(/ at (<no file>|[^ ]+:\d+).*$/, "").slice(0, 60)}"`
		whys.set(r, (whys.get(r) ?? new Set()).add(c.name))
		if (process.env.DETAIL) console.log(`  fixed ${c.name}: ${k} (${r})`)
	}
const nFixed = components.filter((c) => c.fixed).length
if (nFixed) console.log(`options fixed in ${nFixed} shapes:`)
for (const [r, set] of [...whys].sort((a, b) => b[1].size - a[1].size))
	console.log(`  ${set.size} × ${r}: ${[...set].slice(0, 6).join(", ")}${set.size > 6 ? ", …" : ""}`)

const outDir = process.env.OUT_DIR ?? join(here, "../out")
mkdirSync(outDir, { recursive: true })
const code = generate(components, ctikzVersion())
const file = join(outDir, "survey.ts")
writeFileSync(file, code)
writeFileSync(join(outDir, "survey.schema.json"), JSON.stringify(schema(components, ctikzVersion()), null, "\t"))
console.log(
	`generated ${(code.length / 1024).toFixed(0)} KiB (${(gzipSync(code).length / 1024).toFixed(0)} KiB gzipped) for ${components.length} shapes`
)
const gen = (await import(pathToFileURL(file).href)) as Record<string, unknown>
const nParams = components.map((c) => Object.keys(c.params).length).sort((a, b) => a - b)
const count = (k: string) => (code.match(new RegExp(`^\\s*${k}`, "gm")) ?? []).length
console.log(
	`parameters per shape: median ${nParams[nParams.length >> 1]}, max ${nParams[nParams.length - 1]}; ` +
		`${count("if \\(")} ifs, ${count("for \\(;;\\)")} loops; ` +
		`transpile time per shape: median ${times.sort((a, b) => a - b)[times.length >> 1].toFixed(0)} ms, max ${times[times.length - 1].toFixed(0)} ms`
)
let seed = 4711
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
/**
 * Variations of the defaults: integers stay or grow by one, other numbers scale by 0.8–1.25,
 * booleans flip, choices pick from their domain, and the common string options switch between
 * their "off" value and a value.
 */
const vary = (k: string, v: number | string | boolean, domain?: string[]): number | string | boolean => {
	if (typeof v === "boolean") return rnd() < 0.5 ? v : !v
	if (typeof v === "string") {
		if (domain) return domain[Math.floor(rnd() * domain.length)]
		const pick = (a: string, b: string) => (rnd() < 0.5 ? a : b)
		if (TEXT_KEYS.test(k)) return /font(2|ud)?$/.test(k) ? pick(v, "\\small ") : pick(v, "$x_1$")
		// "none" only where it is the default (elsewhere the key needs a real value)
		if (k.endsWith("/thickness")) return pick(v, "1.5")
		if (k.endsWith("fill")) return pick(v, "red")
		if (k.endsWith("/color") || k === "color") return pick(v, "red")
		if (k.endsWith("/dash")) return pick("default", "{2pt}{1pt}")
		// values that the shape splits into characters
		const digits = (n: number, of: string) =>
			Array.from({ length: n }, () => of[Math.floor(rnd() * of.length)]).join("")
		if (k === "transistor circle/partial borders") return pick(v, digits(4, "012"))
		if (k === "tubes/partial borders") return pick(v, digits(6, "012"))
		if (k === "seven seg/bits") return digits(7, "01")
		// pin lists (items, ranges in either order, blanks)
		if (/draw only (\w+ )?pins$/.test(k)) return pick(v, pick("1, 3-4,,6", "5-2, 7"))
		if (k === "tjumper connections") return digits(1, "012S") + digits(1, "012")
		return v
	}
	return Number.isInteger(v) ? v + (rnd() < 0.5 ? 0 : 1) : Math.round(v * (0.8 + rnd() * 0.45) * 10000) / 10000
}
const cos = (a: number) => Math.cos((a * Math.PI) / 180)
const TURNS: [string, number[]][] = [
	["", [1, 0, 0, 1]],
	...[90, 180, -90, 37, 120].map((a): [string, number[]] => [
		`rotate=${a}`,
		[cos(a), cos(a - 90), -cos(a - 90), cos(a)],
	]),
	["xscale=-1", [-1, 0, 0, 1]],
	["rotate=90, yscale=-1", [0, 1, 1, 0]],
]
const cases: Case[] = []
for (const c of components) {
	const base = {
		shape: c.name,
		// with a border: angle anchors too
		anchors: [
			...c.anchors.keys(),
			...(c.families ?? []).flatMap((f) => f.members),
			...(c.border ? ["0", "30", "135", "-110", "200"] : []),
		],
		lengthKeys: c.lengthKeys,
		flagKeys: c.flagKeys,
		defaults: c.params,
	}
	cases.push({ ...base, params: c.params })
	for (let i = 0; i < VARIANTS; i++) {
		const params = Object.fromEntries(
			Object.entries(c.params).map(([k, v]) => [k, OUTER.includes(k) ? v : vary(k, v, c.domains?.[k])])
		)
		if (DIRECTION in params) params[DIRECTION] = Math.floor(rnd() * 360)
		// a drawing that depends on the node's rotation: turn or mirror the node
		const turned = OUTER[0] in params
		const [options, outer] = TURNS[Math.floor(rnd() * TURNS.length)]
		if (turned) OUTER.forEach((k, j) => (params[k] = outer[j]))
		cases.push({ ...base, params, options: turned ? options : undefined })
	}
}
const traces = runOracle(cases)
const fails = new Map<string, string[]>()
let pass = 0
cases.forEach((c, i) => {
	const id = c.shape.replace(/[^A-Za-z0-9]/g, "_")
	let diff: string | undefined
	if (traces[i].error) diff = `LaTeX error: ${traces[i].error}`
	else
		try {
			diff = compare(traces[i].ops, runGenerated(gen[`${id}_draw`] as never, c.params))
			for (const a of c.anchors ?? []) {
				const want = traces[i].anchors.get(a)
				const got = (gen[`${id}_anchor`] as (rt: Runtime, p: unknown, n: string) => { x: number; y: number })(
					new Runtime(),
					c.params,
					a
				)
				if (c.options)
					[got.x, got.y] = turnPoint(
						OUTER.map((k) => c.params[k] as number),
						got.x,
						got.y
					)
				if (want && (Math.abs(want.x - got.x) > 0.01 || Math.abs(want.y - got.y) > 0.01)) diff ??= `anchor ${a}`
			}
		} catch (err) {
			diff = `runtime: ${(err as Error).message}`
		}
	const notes = components.find((x) => x.name === c.shape)!.notes ?? []
	if (diff && diff.includes("rounded corners")) diff = "uses rounded corners (not implemented)"
	if (diff && process.env.DETAIL) {
		const changed = Object.entries(c.params).filter(([k, v]) => v !== c.defaults?.[k])
		console.log(`${c.shape}: ${diff.slice(0, 120)}\n    ${changed.map(([k, v]) => `${k}=${v}`).join(", ")}`)
	}
	if (diff) {
		const k = diff.replace(/[-\d.]+/g, "#")
		fails.set(k, [...(fails.get(k) ?? []), c.shape])
	} else pass++
})
console.log(`${pass}/${cases.length} match LaTeX`)
for (const [msg, list] of [...fails].sort((a, b) => b[1].length - a[1].length))
	console.log(`  ${list.length} × ${msg}: ${list.slice(0, 8).join(", ")}${list.length > 8 ? ", …" : ""}`)
