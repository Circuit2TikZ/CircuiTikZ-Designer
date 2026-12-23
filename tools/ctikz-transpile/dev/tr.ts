import { runOracle } from "../src/oracle.ts"
const [t] = runOracle([{ shape: process.argv[2], params: {} } as any])
for (const o of t.ops)
	console.log(
		o.op,
		"p" in o ? o.p.map((x) => x.toFixed(3)).join(" ")
		: "mode" in o ? `${o.mode} lw=${o.lw} ${o.cap} ${o.join}`
		: ""
	)
