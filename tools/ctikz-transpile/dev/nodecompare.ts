// usage: [BOX=1] [ONLY=regex] [TOP=n] node dev/nodecompare.ts
// Compares the app's generated node drawings (src/scripts/ctikz/nodeDrawing.ts) with the metadata of
// symbols.svg, for all node variants: pins, text position and box. The drawings themselves are
// compared by symcompare.ts. Only a hint: the box in symbols.svg can include invisible parts, and the
// app measures it again when it loads. Also lists the variants that still need symbols.svg.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { drawNode } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { measure } from "../../../src/scripts/ctikz/svg.ts"

const svg = readFileSync(join(import.meta.dirname, "../../../src/data/symbols.svg"), "utf8")
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : undefined
const attr = (s: string, a: string) => new RegExp(`\\b${a}="([^"]*)"`).exec(s)?.[1]
const num = (s: string, a: string) => Number(attr(s, a) ?? 0)
// BOX=1 compares the boxes too
const diffs: { d: number; text: string }[] = []
const fallback = new Map<string, number>()
const missing = new Map<string, number>()
let drawn = 0
for (const comp of svg.matchAll(/<component ([^>]*type="node"[^>]*)>([\s\S]*?)<\/component>/g)) {
	const name = attr(comp[1], "tikz")!
	if (only && !only.test(name)) continue
	for (const v of comp[2].matchAll(/<variant ([^>]*?)(?:\/>|>([\s\S]*?)<\/variant>)/g)) {
		const body = v[2] ?? ""
		const base = [...body.matchAll(/<option name="([^"]*)"\/>/g)].map((m) => m[1])
		const derived = [...body.matchAll(/<derived option="([^"]*)"/g)].map((m) => [...base, m[1]])
		for (const options of [base, ...derived]) {
			const drawing = drawNode(name, options, null)
			const label = `${name} [${options.join(", ")}]`
			if (!drawing) {
				fallback.set(name, (fallback.get(name) ?? 0) + 1)
				continue
			}
			drawn++
			const check = (what: string, anchor: string, x: number, y: number) => {
				const a = drawing.anchor(anchor)
				if (!a) missing.set(`${name}: ${what}`, (missing.get(`${name}: ${what}`) ?? 0) + 1)
				else
					diffs.push({
						d: Math.hypot(a.x - x, a.y - y),
						text: `${label} ${what}: ${a.x.toFixed(2)},${a.y.toFixed(2)} vs ${x},${y}`,
					})
			}
			for (const p of body.matchAll(/<pin ([^>]*)\/>/g))
				check(`pin ${attr(p[1], "name")}`, attr(p[1], "name")!, num(p[1], "x"), num(p[1], "y"))
			const t = /<textpos ([^>]*)\/>/.exec(body)
			if (t) check("text", "text", num(t[1], "x"), num(t[1], "y"))
			if (!process.env.BOX) continue
			const [, , w, h] = attr(v[1], "viewBox")!
				.split(/[\s,]+/)
				.map(Number)
			const { bounds: b, maxStroke } = measure(drawing.ops)
			// symbols.svg's box includes the lines, so it is larger by at most a line width
			const over = (mine: number, theirs: number) => Math.max(mine - theirs, theirs - mine - maxStroke, 0)
			diffs.push({
				d: Math.max(over(b.x2 - b.x1, w), over(b.y2 - b.y1, h)),
				text: `${label} box: ${(b.x2 - b.x1).toFixed(2)}×${(b.y2 - b.y1).toFixed(2)} vs ${w}×${h}`,
			})
		}
	}
}
diffs.sort((a, b) => b.d - a.d)
const total = [...fallback.values()].reduce((a, b) => a + b, 0)
console.log(`${drawn} variants drawn by the generated code, ${total} with symbols.svg:`)
console.log(`  ${[...fallback].map(([k, n]) => `${k} (${n})`).join(", ")}`)
console.log(`${diffs.filter((x) => x.d < 0.01).length} of ${diffs.length} values within 0.01 px`)
for (const [k, n] of missing) console.log(`  no anchor: ${k} (${n})`)
for (const x of diffs.slice(0, Number(process.env.TOP ?? 40)))
	if (x.d >= 0.01) console.log(`${x.d.toFixed(3)} ${x.text}`)
