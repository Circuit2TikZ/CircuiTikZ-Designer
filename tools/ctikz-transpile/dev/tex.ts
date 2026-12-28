// usage: node tex.ts '<tex code>' macroname...  — run code in the loaded engine, print macros
import { load } from "../src/load.ts"
import { tokenize } from "../src/tex/lexer.ts"
import { toksToString } from "../src/tex/tokens.ts"
const { e } = load()
const cat = new Map([...(await import("../src/tex/lexer.ts")).defaultCatcodes()])
cat.set("@", 11)
e.execToks(tokenize(process.argv[2], cat))
for (const n of process.argv.slice(3)) {
	const m = e.meaning(n) as any
	console.log(n, "=", m?.t === "macro" ? toksToString(m.body) : JSON.stringify(m))
}
