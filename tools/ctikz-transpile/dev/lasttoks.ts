// usage: node dev/lasttoks.ts <shape>  — all options free; draw the shape and on an error print the
// last tokens executed and expanded (for errors without a file position)
import { load } from "../src/load.ts"
import { freeParams } from "../src/transpile.ts"
import { toksToString, type Tok } from "../src/tex/tokens.ts"
const { e, pgf, shapes } = load()
// FIXED=a,b: options to keep at their defaults (as the retry in transpile does)
freeParams(e, pgf, "all", new Set(process.env.FIXED ? process.env.FIXED.split(",") : []))
const ring: string[] = []
const keep = (s: string) => {
	ring.push(s)
	if (ring.length > 60) ring.shift()
}
const exec = e.execute.bind(e)
;(e as unknown as { execute: (t: Tok) => void }).execute = (t) => (keep(toksToString([t])), exec(t))
const expand = e.expandTok.bind(e)
;(e as unknown as { expandTok: (t: Tok) => void }).expandTok = (t) => (
	keep(`>${toksToString([t])}`),
	expand(t as never)
)
try {
	e.explore(() => shapes.drawNode(shapes.get(process.argv[2])))
	console.log("ok")
} catch (err) {
	console.log(String((err as Error).message).slice(0, 200))
	console.log(ring.join(" "))
}
