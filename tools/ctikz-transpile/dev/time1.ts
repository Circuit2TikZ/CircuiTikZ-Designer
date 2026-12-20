// usage: [FREE=all] node dev/time1.ts <shape>…  — transpile shapes alone, with timing
import { transpile } from "../src/transpile.ts"
for (const shape of process.argv.slice(2)) {
	const t0 = performance.now()
	const r = transpile([{ shape, keys: process.env.FREE === "all" ? "all" : [] }])
	console.log(r.stats.join(""), `(${(performance.now() - t0).toFixed(0)} ms with loading)`)
}
