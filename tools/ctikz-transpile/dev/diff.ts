// usage: [FREE=all] [PARAMS='{"k":v}'] node dev/diff.ts <shape>  — prints LaTeX and generated
// ops side by side (PARAMS: options changed from the defaults)
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { transpile } from "../src/transpile.ts"
import { runOracle, runGenerated } from "../src/oracle.ts"
const shape = process.argv[2]
const { code, components } = transpile([{ shape, keys: process.env.FREE === "all" ? "all" : [] }])
// next to src/: the generated code imports ../../../src/scripts/ctikz/runtime.ts
const dir = join(import.meta.dirname, "../out-x")
mkdirSync(dir, { recursive: true })
const f = join(dir, "gen-diff.ts")
writeFileSync(f, code)
const gen = await import(pathToFileURL(f).href)
const c = components[0]
const defaults = { ...c.params }
Object.assign(c.params, JSON.parse(process.env.PARAMS ?? "{}"))
const [t] = runOracle([
	{
		shape,
		params: c.params,
		defaults,
		lengthKeys: c.lengthKeys,
		flagKeys: c.flagKeys,
		anchors: [...c.anchors.keys()],
	} as any,
])
const anchorFn = gen[`${shape.replace(/[^A-Za-z0-9]/g, "_")}_anchor`]
for (const a of c.anchors.keys()) {
	const want = t.anchors.get(a)
	let got: any
	try {
		got = anchorFn(new (await import("../../../src/scripts/ctikz/runtime.ts")).Runtime(0.4), c.params, a)
	} catch (err) {
		got = String(err)
	}
	if (!want || !got.x === undefined || Math.abs(want.x - got.x) > 0.01 || Math.abs(want.y - got.y) > 0.01)
		console.log("anchor", a, JSON.stringify(want), JSON.stringify(got))
}
const ours = runGenerated(gen[`${shape.replace(/[^A-Za-z0-9]/g, "_")}_draw`], c.params)
const s = (o: any) =>
	o.p ? `${o.op} ${o.p.map((x: number) => x.toFixed(3)).join(" ")}`
	: o.mode ? `use ${o.mode} ${o.lw}`
	: o.op
const n = Math.max(t.ops.length, ours.length)
for (let i = 0; i < n; i++) {
	const a = t.ops[i] ? s(t.ops[i]) : "",
		b = ours[i] ? s(ours[i]) : ""
	console.log(`${a === b ? " " : "*"} ${a.padEnd(60)} | ${b}`)
}
