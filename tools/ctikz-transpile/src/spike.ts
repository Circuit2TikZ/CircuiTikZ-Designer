import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { SPIKE, transpile } from "./transpile.ts"
import { compare, runGenerated, runOracle, type Case } from "./oracle.ts"
import { Runtime } from "../../../src/scripts/ctikz/runtime.ts"

// Phase 0 spike: transpile the spike shapes, then compare them with LaTeX for the defaults and
// random option values.

const here = dirname(fileURLToPath(import.meta.url))
const outDir = join(here, "../out")
mkdirSync(outDir, { recursive: true })

const { code, components, stats } = transpile(SPIKE)
const file = join(outDir, "components.ts")
writeFileSync(file, code)
console.log(stats.join("\n"))
console.log(`generated: ${code.length} bytes, ${code.split("\n").length} lines`)

const gen = (await import(pathToFileURL(file).href)) as Record<string, (rt: never, p: Record<string, number>) => void>

// deterministic random numbers
let seed = 12345
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const range = (a: number, b: number) => Math.round((a + rnd() * (b - a)) * 1000) / 1000
const int = (a: number, b: number) => Math.floor(a + rnd() * (b - a + 1))

const RANGES: Record<string, () => number> = {
	"resistors/zigs": () => int(1, 8),
	"bipoles/cuteinductor/coils": () => int(2, 9),
	"resistors/zigzag stub": () => (rnd() < 0.5 ? 0 : range(0.02, 0.2)),
	"bipoles/thickness": () => range(0.5, 4),
	"bipoles/length": () => range(20, 60),
	"lineWidth": () => range(0.2, 1.5),
	"resistors/scale": () => range(0.5, 2),
	"inductors/scale": () => range(0.5, 2),
	"bipoles/cuteinductor/coil aspect": () => range(0.2, 0.8),
	"bipoles/cuteinductor/lower coil height": () => range(0.05, 0.3),
}
const VARIANTS = Number(process.env.VARIANTS ?? 20)
const cases: Case[] = []
for (const c of components) {
	const anchors = [...c.anchors.keys()]
	cases.push({ shape: c.name, params: { ...c.params } as Record<string, number>, anchors })
	for (let i = 0; i < VARIANTS; i++) {
		const params: Record<string, number> = {}
		for (const k of Object.keys(c.params)) params[k] = (RANGES[k] ?? (() => range(0.1, 1.5)))()
		cases.push({ shape: c.name, params, anchors })
	}
}
const t0 = performance.now()
const traces = runOracle(cases)
console.log(`oracle: ${cases.length} cases in ${(performance.now() - t0).toFixed(0)} ms`)
let fails = 0
let opsTotal = 0
let anchorsTotal = 0
type AnchorFn = (rt: Runtime, p: Record<string, unknown>, name: string) => { x: number; y: number }
cases.forEach((c, i) => {
	const id = c.shape.replace(/[^A-Za-z0-9]/g, "_")
	const ours = runGenerated(gen[`${id}_draw`] as never, c.params)
	const tol = Number(process.env.TOL ?? 0.01)
	let diff = traces[i].error ? `LaTeX error: ${traces[i].error}` : compare(traces[i].ops, ours, tol)
	for (const name of c.anchors ?? []) {
		const want = traces[i].anchors.get(name)
		const got = (gen[`${id}_anchor`] as unknown as AnchorFn)(new Runtime(), c.params, name)
		anchorsTotal++
		if (!want) diff ??= `anchor ${name} missing in the LaTeX trace`
		else if (Math.abs(want.x - got.x) > tol || Math.abs(want.y - got.y) > tol)
			diff ??= `anchor ${name}: (${want.x}, ${want.y}) vs (${got.x}, ${got.y})`
	}
	if (process.env.SHOW === String(i)) console.log(JSON.stringify(traces[i]), "\n", JSON.stringify(ours))
	opsTotal += ours.length
	if (diff) {
		fails++
		if (fails <= 10) console.log(`FAIL ${c.shape} ${JSON.stringify(c.params)}: ${diff}`)
	}
})
console.log(
	`${cases.length - fails}/${cases.length} cases match (${opsTotal} path operations, ${anchorsTotal} anchors compared)`
)
process.exitCode = fails ? 1 : 0
