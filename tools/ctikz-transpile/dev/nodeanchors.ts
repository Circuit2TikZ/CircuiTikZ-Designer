import { load } from "../src/load.ts"
import { toksToString } from "../src/tex/tokens.ts"

// usage: node dev/nodeanchors.ts <shape>  — the anchors a node defines when it is created (at the
// defaults): the families found and the anchors left one by one, with their code
const { shapes } = load()
const r = shapes.anchorFamilies(shapes.get(process.argv[2]))
for (const f of r.families)
	console.log(`family ${f.prefix}<n> (${f.members.size}): ${toksToString(f.code).slice(0, 200)}`)
for (const [n, c] of r.single) console.log(`single ${n}: ${toksToString(c).slice(0, 200)}`)
