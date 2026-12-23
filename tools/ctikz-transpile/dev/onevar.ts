// usage: node dev/onevar.ts <shape>  — all options free; change one parameter at a time
// (booleans flip, numbers ×1.25 or +1, choices take their second value) and list the ones whose
// drawing or anchors differ from LaTeX. Finds the option behind a failing random variant.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { generate } from "../src/codegen.ts"
import { ctikzVersion } from "../src/load.ts"
import { compare, runGenerated, runOracle, type Case } from "../src/oracle.ts"
import { Runtime } from "../../../src/scripts/ctikz/runtime.ts"
import { transpile } from "../src/transpile.ts"

const [c] = transpile([{ shape: process.argv[2], keys: "all" }]).components
const outDir = process.env.OUT_DIR ?? join(import.meta.dirname, "../out-x")
mkdirSync(outDir, { recursive: true })
const file = join(outDir, "onevar.ts")
writeFileSync(file, generate([c], ctikzVersion()))
const gen = (await import(pathToFileURL(file).href)) as Record<string, unknown>
const id = c.name.replace(/[^A-Za-z0-9]/g, "_")
const cases: (Case & { what: string })[] = []
for (const [k, v] of Object.entries(c.params)) {
	let w: unknown
	if (typeof v === "boolean") w = !v
	else if (typeof v === "number") w = Number.isInteger(v) ? v + 1 : Math.round(v * 1.25 * 1e4) / 1e4
	else if (c.domains?.[k]?.length) w = c.domains[k][1]
	else continue
	cases.push({
		shape: c.name,
		params: { ...c.params, [k]: w as never },
		defaults: c.params,
		flagKeys: c.flagKeys,
		lengthKeys: c.lengthKeys,
		anchors: [...c.anchors.keys()],
		what: `${k}=${w}`,
	})
}
const traces = runOracle(cases)
let bad = 0
cases.forEach((cs, i) => {
	let diff: string | undefined
	if (traces[i].error) diff = `LaTeX error: ${traces[i].error}`
	else
		try {
			diff = compare(traces[i].ops, runGenerated(gen[`${id}_draw`] as never, cs.params))
			for (const a of cs.anchors ?? []) {
				const want = traces[i].anchors.get(a)
				const got = (gen[`${id}_anchor`] as (rt: Runtime, p: unknown, n: string) => { x: number; y: number })(
					new Runtime(),
					cs.params,
					a
				)
				if (want && (Math.abs(want.x - got.x) > 0.01 || Math.abs(want.y - got.y) > 0.01)) diff ??= `anchor ${a}`
			}
		} catch (err) {
			diff = `runtime: ${(err as Error).message}`
		}
	if (diff) {
		bad++
		console.log(`${cs.what}: ${diff.slice(0, 160)}`)
	}
})
console.log(`${cases.length - bad}/${cases.length} single changes match`)
