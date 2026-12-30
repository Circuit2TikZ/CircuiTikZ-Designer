// usage: [ONLY=regex] [TOP=n] node dev/scalecheck.ts
// Compares the app's scaled nodes (src/scripts/ctikz/nodeDrawing.ts) with LaTeX: drawings and pins of all nodes in
// the app, with each option and some values of each number on their own, scaled, mirrored and rotated, with line widths and thicknesses. The lines have
// to keep their width.
import * as generated from "../../../src/generated/ctikz/components.ts"
import { LIBRARY } from "../../../src/generated/ctikz/library.ts"
import { numberCases } from "./numbercases.ts"
import { pinsOf } from "../../../src/scripts/ctikz/library.ts"
import { pinLabelOptions } from "../../../src/scripts/ctikz/pinLabels.ts"
import { thicknessKey } from "../../../src/scripts/ctikz/classKeys.ts"
import { documentOptions, effectiveParams, prepareNode } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { numberOptions } from "../../../src/scripts/ctikz/optionSwitches.ts"
import { OUTER } from "../src/ir.ts"
import { compare, runGenerated, runOracle, turnPoint, unordered, type Case } from "../src/oracle.ts"

const nodes = LIBRARY.filter((component) => component.type === "node")
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : undefined
const fns = generated as unknown as Record<string, any>

const TURNS = [
	{ rotation: 0, scaleX: 2, scaleY: 2, lineWidth: 0.4 },
	{ rotation: 0, scaleX: 0.5, scaleY: -0.5, lineWidth: 2 },
	{ rotation: 30, scaleX: -1.5, scaleY: 1.5, lineWidth: 1, thickness: 4 },
	{ rotation: 90, scaleX: 2, scaleY: 1, lineWidth: 0.4, thickness: 1 },
]
/** Labels of flip-flop pins: texts, clock wedges and negation circles */
const PIN_LABELS = [
	{ "pin 1": { text: "A" }, "pin 2": { text: "$x_1$, y", clock: true }, "pin 5": { text: "\\ctikztextnot{EN}" } },
	{ "pin 3": { negated: true, clock: true }, "pin 4": { text: "", negated: true }, "pin 6": { clock: true } },
	{ "up": { text: "S", clock: true, negated: true }, "down": { text: "R", negated: true }, "pin 1": { text: "" } },
	{ "up": { clock: true }, "down": { text: "$\\alpha$", clock: true }, "pin 5": { clock: true, negated: true } },
]
const cases: (Case & { label: string; turn: number; name: string; list: string[] })[] = []
for (const node of nodes) {
	if (only && !only.test(node.id)) continue
	// The options last: `european xnor style=direct` changes the shape for the rest of the LaTeX document.
	const options = [...node.choices.flatMap((choice) => choice.options), ...node.options].map((o) => o.name)
	const numbers = numberCases(node.numbers).map((values) => numberOptions(node.numbers!, values, true))
	const labels = node.pinLabels ? PIN_LABELS.map(pinLabelOptions) : []
	for (const list of [[], ...numbers, ...labels, ...options.map((o) => [o])])
		TURNS.forEach(({ rotation, scaleX, scaleY, lineWidth, thickness }, turn) => {
			const key = thickness && thicknessKey("node", node.id)
			const drawn = key ? [...list, `circuitikz/${key}=${thickness}`] : list
			const keys = [
				node.id,
				...drawn,
				`line width=${lineWidth}pt`,
				`rotate=${rotation}`,
				`xscale=${scaleX}`,
				`yscale=${scaleY}`,
			]
			cases.push({
				shape: "",
				params: {},
				code: `\\ctikzset{${documentOptions.package}}\\node[${keys.join(", ")}] (n) at (0,0) {};`,
				anchors: ["north east", "west", ...pinsOf(node, list, effectiveParams("node", node.id, list))],
				label: keys.join(", "),
				turn,
				name: node.id,
				list: drawn,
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
	const node = diff ? null : prepareNode(c.name, c.list, null, TURNS[c.turn], TURNS[c.turn].lineWidth)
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
