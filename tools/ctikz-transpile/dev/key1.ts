// usage: node dev/key1.ts <full key> [value]  — run one key in the all-free state (as options.ts)
import { input } from "../src/ir.ts"
import { load } from "../src/load.ts"
import { freeParams } from "../src/transpile.ts"
import { ch, cs, strToks, toksToString } from "../src/tex/tokens.ts"
const { e, pgf } = load()
freeParams(e, pgf, "all")
const [key, value] = process.argv.slice(2)
const arg = [...strToks(key), ch("="), ...(value ? strToks(value) : [{ k: "sym" as const, v: input("@value") }])]
// DEBUG=1: log every 200000th executed token (finds loops that never end)
if (process.env.DEBUG) {
	const exec = e.execute.bind(e)
	let n = 0
	;(e as unknown as { execute: typeof exec }).execute = (t) => {
		if (++n % 200000 === 0) console.log(n, toksToString([t]), e.where())
		return exec(t)
	}
	const expand = e.expandTok.bind(e)
	let x = 0
	;(e as unknown as { expandTok: typeof expand }).expandTok = (t) => {
		if (++x % 200000 === 0) console.log("expand", x, toksToString([t]), e.where())
		return expand(t)
	}
}
let leaves = 0
const t0 = performance.now()
const stmts = e.explore(
	() => e.execToks([cs("pgfkeys"), ch("{", 1), ...arg, ch("}", 2)]),
	() => {
		leaves++
		if (leaves % 100 === 0) console.log(leaves, "leaves", (performance.now() - t0).toFixed(0), "ms")
	},
	Number(process.env.MAX ?? 16)
)
console.log(leaves, "leaves", JSON.stringify(stmts).slice(0, 300), toksToString([]))
