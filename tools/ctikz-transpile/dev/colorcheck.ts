// usage: [GEN=out-free/survey.ts] [N=names per difference] node dev/colorcheck.ts
// Compares the component colors with LaTeX, for every generated shape: `fill=red` against
// setComponentFill, and `draw=blue` against the runtime's color `.`.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { compare, runGenerated, runOracle, type Case } from "../src/oracle.ts"
import { setComponentFill } from "../../../src/scripts/ctikz/optstore.ts"

const file = join(import.meta.dirname, "..", process.env.GEN ?? "out-free/survey.ts")
const gen = (await import(pathToFileURL(file).href)) as Record<string, any>
const { shapes } = JSON.parse(readFileSync(file.replace(/\.ts$/, ".schema.json"), "utf8"))
const cases: (Case & { id: string; kind: string })[] = []
for (const [shape, s] of Object.entries<any>(shapes)) {
	// both lists of options: the body diode and the circle have fills of their own
	for (const [kind, options] of Object.entries({
		fill: "fill=red",
		draw: "draw=blue",
		both: "fill=red, draw=blue, bodydiode, tr circle",
	}))
		cases.push({ shape, id: s.id, kind, params: {}, options })
}
const traces = runOracle(cases)
const fails = new Map<string, string[]>()
const N = Number(process.env.N ?? 12)
let pass = 0
cases.forEach((c, i) => {
	const p = { ...gen.DEFAULTS, ...(gen[`${c.id}_defaults`] ?? {}) }
	if (c.kind === "both") p["bodydiode"] = p["tr circle"] = true
	if (c.kind !== "draw") setComponentFill(p, "red")
	let diff = traces[i].error && `LaTeX error: ${traces[i].error}`
	if (!diff) {
		const ops = runGenerated(gen[`${c.id}_draw`], p)
		for (const o of ops)
			if (o.op === "use" || o.op === "text") {
				if (c.kind !== "fill" && o.op === "use" && o.stroke === ".") o.stroke = "blue"
				if (c.kind !== "fill" && o.fill === ".") o.fill = "blue"
				if (c.kind !== "draw" && o.fill === "initial") o.fill = "red"
			}
		diff = compare(traces[i].ops, ops)
	}
	if (diff) {
		const k = `${c.kind}: ${diff.replace(/^op \d+: /, "").slice(0, 70)}`
		fails.set(k, [...(fails.get(k) ?? []), c.shape])
	} else pass++
})
console.log(`${pass}/${cases.length} match LaTeX`)
for (const [k, l] of [...fails].sort((a, b) => b[1].length - a[1].length))
	console.log(`  ${l.length} × ${k}: ${l.slice(0, N).join(", ")}${l.length > N ? ", …" : ""}`)
