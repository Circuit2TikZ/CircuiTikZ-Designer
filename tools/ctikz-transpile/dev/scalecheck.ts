// usage: [ONLY=regex] [TOP=n] node dev/scalecheck.ts
// Compares the app's scaled nodes (src/scripts/ctikz/nodeDrawing.ts) with LaTeX: drawings and pins of all nodes in
// nodes.jsonc, with each option on its own, scaled, mirrored and rotated. The lines have to keep their width.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import * as generated from "../../../src/generated/ctikz/components.ts"
import { documentOptions, prepareNode } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { OUTER } from "../src/ir.ts"
import { compare, runGenerated, runOracle, turnPoint, unordered, type Case } from "../src/oracle.ts"

interface Option {
	name: string
	enumOptions?: Option[]
}
const { nodes } = JSON.parse(
	readFileSync(join(import.meta.dirname, "../../symbol-convert/nodes.jsonc"), "utf8")
		.replace(/\/\/.*$/gm, "")
		.replace(/,(\s*[}\]])/g, "$1")
) as { nodes: { name: string; pins?: (string | { name: string })[]; options?: Option[] }[] }
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : undefined
const fns = generated as unknown as Record<string, any>

const TURNS = [
	{ rotation: 0, scaleX: 2, scaleY: 2 },
	{ rotation: 0, scaleX: 0.5, scaleY: -0.5 },
	{ rotation: 30, scaleX: -1.5, scaleY: 1.5 },
	{ rotation: 90, scaleX: 2, scaleY: 1 },
]
const cases: (Case & { label: string; turn: number; name: string; list: string[] })[] = []
for (const node of nodes) {
	if (only && !only.test(node.name)) continue
	const options = (node.options ?? []).flatMap((o) => (o.enumOptions ?? [o]).map((x) => x.name))
	for (const list of [[], ...options.map((o) => [o])])
		TURNS.forEach(({ rotation, scaleX, scaleY }, turn) => {
			const keys = [node.name, ...list, `rotate=${rotation}`, `xscale=${scaleX}`, `yscale=${scaleY}`]
			cases.push({
				shape: "",
				params: {},
				code: `\\ctikzset{${documentOptions.package}}\\node[${keys.join(", ")}] (n) at (0,0) {};`,
				anchors: ["north east", "west", ...(node.pins ?? []).map((p) => (typeof p === "string" ? p : p.name))],
				label: keys.join(", "),
				turn,
				name: node.name,
				list,
			})
		})
}

const traces = runOracle(cases)
const fails = new Map<string, string[]>()
const passed = TURNS.map(() => 0)
let reordered = 0
cases.forEach((c, i) => {
	const { rotation, scaleX, scaleY } = TURNS[c.turn]
	const size: [number, number] = [Math.abs(scaleX), Math.abs(scaleY)]
	const [cos, sin] = [Math.cos((rotation * Math.PI) / 180), Math.sin((rotation * Math.PI) / 180)]
	const outer = [cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY]
	let diff = traces[i].error && `LaTeX error: ${traces[i].error}`
	const node = diff ? null : prepareNode(c.name, c.list, null, TURNS[c.turn])
	if (!node) diff ??= "not drawn"
	else {
		const params = { ...(node.params as Case["params"]), ...Object.fromEntries(OUTER.map((k, j) => [k, outer[j]])) }
		const ops = runGenerated(fns[`${node.id}_draw`], params, size)
		diff = compare(traces[i].ops, ops)
		// `unordered` leaves out the texts
		if (diff && !ops.some((o) => o.op === "text") && !compare(unordered(traces[i].ops), unordered(ops), 0.02)) {
			diff = undefined
			reordered++
		}
		const rest = outer.map((v, j) => v / size[j < 2 ? 0 : 1])
		for (const [name, want] of traces[i].anchors) {
			try {
				const p = node.anchor(() => undefined, name)
				const [x, y] = turnPoint(rest, p.x, p.y)
				if (Math.hypot(x - want.x, y - want.y) > 0.015)
					diff ??= `anchor ${name}: ${want.x},${want.y} vs ${x.toFixed(4)},${y.toFixed(4)}`
			} catch {
				diff ??= `no anchor ${name}`
			}
		}
	}
	if (!diff) passed[c.turn]++
	else {
		const k = diff.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, "#")
		fails.set(k, [...(fails.get(k) ?? []), `${c.label}: ${diff}`])
	}
})
TURNS.forEach(({ rotation, scaleX, scaleY }, i) =>
	console.log(
		`rotate=${rotation}, scale ${scaleX},${scaleY}: ${passed[i]}/${cases.length / TURNS.length} match LaTeX`
	)
)
console.log(`(${reordered} with the points in another order)`)
for (const [k, l] of [...fails].sort((a, b) => b[1].length - a[1].length)) {
	console.log(`${l.length} × ${k}`)
	for (const x of l.slice(0, Number(process.env.TOP ?? 4))) console.log(`    ${x}`)
}
