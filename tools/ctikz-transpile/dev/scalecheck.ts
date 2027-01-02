// usage: [ONLY=regex] [TOP=n] node dev/scalecheck.ts
// Compares the app's scaled nodes (src/scripts/ctikz/nodeDrawing.ts) with LaTeX: drawings and pins of all nodes in
// the app, with each option and some values of each number on their own, scaled, mirrored and rotated, with line widths and thicknesses. The lines have
// to keep their width.
// C1, E1, … of the bjtnpn and bjtpnp differ if the node has a line width: LaTeX computes them with the one where the anchor is used.
import * as generated from "../../../src/generated/ctikz/components.ts"
import { LIBRARY } from "../../../src/generated/ctikz/library.ts"
import { numberCases } from "./numbercases.ts"
import { pinsOf } from "../../../src/scripts/ctikz/library.ts"
import { type LabeledShape, pinLabelOptions, type SetPinLabel } from "../../../src/scripts/ctikz/pinLabels.ts"
import { thicknessKey } from "../../../src/scripts/ctikz/classKeys.ts"
import { documentOptions, effectiveParams, prepareNode } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { numberOptions, tikzOption } from "../../../src/scripts/ctikz/optionSwitches.ts"
import type { Op } from "../../../src/scripts/ctikz/runtime.ts"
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
/** Labels of flip-flop pins */
const FLIPFLOP_LABELS: Record<string, SetPinLabel>[] = [
	{ "pin 1": { text: "A" }, "pin 2": { text: "$x_1$, y", clock: true }, "pin 5": { text: "\\ctikztextnot{EN}" } },
	{ "pin 3": { negated: true, clock: true }, "pin 4": { text: "", negated: true }, "pin 6": { clock: true } },
	{ "up": { text: "S", clock: true, negated: true }, "down": { text: "R", negated: true }, "pin 1": { text: "" } },
	{ "up": { clock: true }, "down": { text: "$\\alpha$", clock: true }, "pin 5": { clock: true, negated: true } },
]
const FLIPFLOP = FLIPFLOP_LABELS.map((labels) => pinLabelOptions("flipflop", labels))
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
/** Labels of multiplexer pins at all places, for the first `n` pins of each side */
const muxLabels = (n: number, kinds: (side: string, i: number) => string[]) =>
	`muxdemux label={${["L", "R", "B", "T"].flatMap((side) => range(n).flatMap((i) => kinds(side, i))).join(", ")}}`
const OUTSIDE: Record<string, string[]> = { L: ["LU", "LD"], R: ["RU", "RD"], B: ["BL", "BR"], T: ["TL", "TR"] }
const MANY = "muxdemux def={NL=5, NR=3, NB=4, NT=2, Lh=8, Rh=4, w=5}"
const INSET = "muxdemux def={Lh=4, NL=2, Rh=8, NR=1, NB=1, NT=1, w=5, inset w=1, inset Lh=2, inset Rh=0}"
/** Labels of pins: texts, clock wedges and negation circles */
const PIN_LABELS: Record<LabeledShape, string[][]> = {
	muxdemux: [
		pinLabelOptions("muxdemux", {
			"lpin 1": { text: "A" },
			"lpin 2": { text: "$x_1$, y", clock: true },
			"rpin 1": { text: "\\ctikztextnot{EN}", negated: true },
			"bpin 1": { text: "0.50", clock: true, negated: true },
			"bpin 2": { clock: true },
		}),
		[MANY, muxLabels(5, (side, i) => [`${side}${i}=${side}i${i}`])],
		[MANY, muxLabels(5, (side, i) => [`${side}${i}=x${i}`, `c${side}${i}=${i % 2}`, `n${side}${i}=${i % 3}`])],
		[MANY, muxLabels(5, (side, i) => OUTSIDE[side].map((kind) => `${kind}${i}=${kind}${i}`))],
		[MANY, muxLabels(5, (side, i) => [`wi${side}${i}=${i % 2 ? 1 : -1}`, `wo${side}${i + 1}=${i % 3 ? 1 : -1}`])],
		[MANY, "muxdemux label={N=n, S=s, W=w, E=e, Ni=ni, Si=si, Wi=wi, Ei=ei}"],
		[INSET, muxLabels(2, (side, i) => [`${side}${i}=a${i}`, `c${side}${i}=1`, `n${side}${i}=1`])],
		[INSET, "muxdemux label={L1=1, L2=, LU1=true, N=a, Wi={b, c}, cL2=-1, L9=x}", "no input leads"],
		[
			MANY,
			"circuitikz/multipoles/muxdemux/square pins=1",
			muxLabels(5, (side, i) => [`${side}${i}=q`, `n${side}${i}=1`]),
		],
		[MANY, "circuitikz/muxdemux/inner label xsep=6pt", muxLabels(3, (side, i) => [`${side}${i}=q`])],
	],
	flipflop: FLIPFLOP,
}
const cases: (Case & { label: string; turn: number; name: string; list: string[] })[] = []
for (const node of nodes) {
	if (only && !only.test(node.id)) continue
	// The options last: `european xnor style=direct` changes the shape for the rest of the LaTeX document.
	const options = [...node.choices.flatMap((choice) => choice.options), ...node.options].map((o) => o.name)
	const numbers = numberCases(node.numbers).map((values) => numberOptions(node.numbers!, values, true))
	const labels = node.pinLabels ? PIN_LABELS[node.pinLabels] : []
	// with the segments of a display that are on and off
	const colors = (node.colors ?? []).flatMap(({ key }) =>
		["red!50!blue", "rgb,255:red,18;green,52;blue,86"].map((color) => [
			tikzOption(key, color, true),
			"circuitikz/seven seg/value=5",
			"circuitikz/seven seg/dot=on",
		])
	)
	const texts = (node.texts ?? []).map((key) => [`${key}=$x_1$ y`])
	for (const list of [[], ...numbers, ...labels, ...colors, ...texts, ...options.map((o) => [o])])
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
		if (diff && !compare(unordered(traces[i].ops), unordered(ops), 0.02)) {
			const textsOnly = (ops: Op[]) => ops.filter((o) => o.op === "text")
			diff = compare(textsOnly(traces[i].ops), textsOnly(ops))
			if (!diff) reordered++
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
