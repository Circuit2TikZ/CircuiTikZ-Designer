// usage: [PARAMS='{"k":v}'] node dev/angle.ts <shape> <angle>…  — angle anchors, LaTeX vs
// generated, with all options free (PARAMS: options changed from the defaults)
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { generate } from "../src/codegen.ts"
import { ctikzVersion } from "../src/load.ts"
import { runOracle } from "../src/oracle.ts"
import { Runtime } from "../../../src/scripts/ctikz/runtime.ts"
import { transpile } from "../src/transpile.ts"

const [shape, ...angles] = process.argv.slice(2)
const [c] = transpile([{ shape, keys: "all" }]).components
const dir = join(import.meta.dirname, "../out-x")
mkdirSync(dir, { recursive: true })
const f = join(dir, "angle.ts")
writeFileSync(f, generate([c], ctikzVersion()))
const gen = (await import(pathToFileURL(f).href)) as Record<string, unknown>
const params = { ...c.params, ...JSON.parse(process.env.PARAMS ?? "{}") }
const [t] = runOracle([
	{ shape, params, defaults: c.params, flagKeys: c.flagKeys, lengthKeys: c.lengthKeys, anchors: angles },
])
const fn = gen[`${shape.replace(/[^A-Za-z0-9]/g, "_")}_anchor`] as (rt: Runtime, p: unknown, n: string) => unknown
for (const a of angles) console.log(a, JSON.stringify(t.anchors.get(a)), JSON.stringify(fn(new Runtime(), params, a)))
