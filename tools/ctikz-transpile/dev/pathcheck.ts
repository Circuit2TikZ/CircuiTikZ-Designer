// usage: [ONLY=regex] [TOP=n] node dev/pathcheck.ts
// Compares the app's path components (src/scripts/ctikz/nodeDrawing.ts: symbol, leads, poles) with LaTeX's
// `\draw (a) to[…] (b);`, for all path components of the app with each option on its own, and changing directions,
// `mirror`, `invert`, scales, line widths, thicknesses, poles, colors and voltage conventions. Texts are compared by the survey.
import * as generated from "../../../src/generated/ctikz/components.ts"
import { LIBRARY } from "../../../src/generated/ctikz/library.ts"
import { thicknessKey } from "../../../src/scripts/ctikz/classKeys.ts"
import { documentOptions, preparePathSymbol, preparePole } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { Runtime, type Op } from "../../../src/scripts/ctikz/runtime.ts"
import { OUTER } from "../src/ir.ts"
import { compare, runGenerated, runOracle, unordered, type Case } from "../src/oracle.ts"

const paths = LIBRARY.filter((component) => component.type === "path")
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : undefined
const CM = 72.27 / 2.54
const fns = generated as unknown as Record<string, any>

interface Placement {
	end: [number, number]
	mirror: boolean
	invert: boolean
	scale: number
	lineWidth: number
	/** of the symbol, relative to the line width */
	thickness?: number
	poles: [string, string]
	color: string
	fill: boolean
	convention: string
}
const TURNS: Placement[] = [
	{
		end: [4, 0],
		mirror: false,
		invert: false,
		scale: 1,
		lineWidth: 0.4,
		poles: ["none", "none"],
		color: "",
		fill: false,
		convention: "noold",
	},
	{
		end: [0, 4],
		mirror: true,
		invert: false,
		scale: 1,
		lineWidth: 2,
		poles: ["circ", "ocirc"],
		color: "blue",
		fill: false,
		convention: "RP",
	},
	{
		end: [-3, 2],
		mirror: false,
		invert: true,
		scale: 1.5,
		lineWidth: 1,
		thickness: 4,
		poles: ["ocirc", "odiamondpole"],
		color: "",
		fill: true,
		convention: "EF",
	},
	{
		end: [1, -4],
		mirror: true,
		invert: true,
		scale: 0.7,
		lineWidth: 0.4,
		thickness: 1,
		poles: ["squarepole", "osquarepole"],
		color: "blue",
		fill: true,
		convention: "old",
	},
]

const cases: Case[] = []
const mine: { label: string; ops: () => Op[] | string; texts: boolean }[] = []
for (const p of paths) {
	if (only && !only.test(p.id)) continue
	const options = [...p.options, ...p.choices.flatMap((choice) => choice.options)].map((o) => o.name)
	const texts = p.texts ? [p.texts.map((key) => `${key}=$x_1$ y${key}`)] : []
	for (const list of [[], ...texts, ...options.map((o) => [o])])
		for (const t of TURNS) {
			const fill = t.fill && p.fillable ? "red" : null
			const thickness = t.thickness && thicknessKey("path", p.id)
			const drawn = thickness ? [...list, `${thickness}=${t.thickness}`] : list
			const keys = [p.id, ...drawn]
			if (t.color) keys.push(`color=${t.color}`)
			if (fill) keys.push(`fill=${fill}`)
			if (t.mirror) keys.push("mirror")
			if (t.invert) keys.push("invert")
			keys.push(`bipole nodes={${t.poles[0]}}{${t.poles[1]}}`)
			if (t.scale !== 1) keys.push(`/tikz/circuitikz/bipoles/length=${t.scale * 1.4}cm`)
			const doc = `${documentOptions.package}, voltage dir=${t.convention}`
			cases.push({
				shape: "",
				params: {},
				// LaTeX boxes the poles before the path sets its line width: in the PDF they have it, but the trace only
				// knows it if it is set before
				code:
					`\\ctikzset{${doc}}\\begin{pgfscope}\\pgfsetlinewidth{${t.lineWidth}pt}` +
					`\\draw[line width=${t.lineWidth}pt] (0,0) to[${keys.join(", ")}] (${t.end.join()});\\end{pgfscope}`,
			})
			mine.push({ label: keys.join(", "), ops: () => draw(p.id, drawn, fill, t), texts: texts.includes(list) })
		}
}

function draw(name: string, options: string[], fill: string | null, t: Placement): Op[] | string {
	const direction = (Math.atan2(t.end[1], t.end[0]) * 180) / Math.PI
	const end = t.end.map((x) => x * CM) as [number, number]
	const symbol = preparePathSymbol(name, options, fill, {
		direction,
		mirror: t.mirror,
		invert: t.invert,
		scale: t.scale,
		lineWidth: t.lineWidth,
		voltageConvention: t.convention,
	})
	if (!symbol) return "not drawn"
	const [sx, sy] = [t.invert ? -1 : 1, t.mirror ? -1 : 1]
	const [c, s] = [Math.cos((direction * Math.PI) / 180), Math.sin((direction * Math.PI) / 180)].map((x) =>
		Math.abs(x) < 1e-9 ? 0 : x
	)
	const outer = [c * sx, s * sx, -s * sy, c * sy]
	const mid: [number, number] = [end[0] / 2, end[1] / 2]
	const place = (ops: Op[], [x, y]: [number, number]) => {
		for (const o of ops) {
			if (o.op === "text") {
				if ([".", "initial", "document"].includes(o.fill)) o.fill = t.color || "black"
				o.m[4] += x
				o.m[5] += y
			}
			const points = "p" in o ? o.p : []
			for (let i = 0; i < points.length; i += 2) {
				points[i] += x
				points[i + 1] += y
			}
			// `color` in `to[…]` sets every color that isn't set explicitly (also to black), `fill` is only asked for by the shapes
			if (o.op === "use")
				for (const k of ["stroke", "fill"] as const)
					if ([".", "initial", "document"].includes(o[k])) o[k] = t.color || "black"
		}
		return ops
	}
	const body = runGenerated(fns[`${symbol.id}_draw`], {
		...(symbol.params as Case["params"]),
		...Object.fromEntries(OUTER.map((k, i) => [k, outer[i]])),
	})
	// the leads: one path of the enclosing \draw
	const leadEnd = (anchor: string): [number, number] => {
		const a = symbol.anchor(() => undefined, anchor)
		return [outer[0] * a.x + outer[2] * a.y + mid[0], outer[1] * a.x + outer[3] * a.y + mid[1]]
	}
	const [first, second] = t.invert ? [...symbol.pathAnchors].reverse() : symbol.pathAnchors
	const rt = new Runtime(t.lineWidth)
	rt.moveto(0, 0)
	rt.lineto(...leadEnd(first))
	rt.moveto(...leadEnd(second))
	rt.lineto(...end)
	rt.usePath("stroke")
	const poles = t.poles.flatMap((pole, i) => {
		if (pole === "none") return []
		const prepared = preparePole(pole, fill, t.scale, "", t.lineWidth)
		return prepared ?
				place(runGenerated(fns[`${prepared.id}_draw`], prepared.params as Case["params"]), i ? end : [0, 0])
			:	[]
	})
	// LaTeX draws the nodes after the path, but it boxes (and traces) them before
	return [...place(body, mid), ...poles, ...rt.ops]
}

const textsOnly = (ops: Op[]) => ops.filter((o) => o.op === "text")
const withoutTexts = (ops: Op[]) => ops.filter((o) => o.op !== "text")
/** Without texts, and without the moves of \drawpoles, which draw nothing */
const traced = (ops: Op[]) =>
	withoutTexts(ops).filter((o, i, ops) => !(o.op === "M" && ops[i + 1]?.op === "M" && i > ops.length - 9))

const traces = runOracle(cases)
const fails = new Map<string, string[]>()
let pass = 0
let reordered = 0
mine.forEach((m, i) => {
	let diff = traces[i].error && `LaTeX error: ${traces[i].error}`
	if (!diff) {
		const ops = m.ops()
		if (typeof ops === "string") diff = ops
		else {
			diff = compare(traced(traces[i].ops), withoutTexts(ops))
			if (diff && !compare(unordered(traces[i].ops), unordered(ops), 0.02)) {
				diff = undefined
				reordered++
			}
			if (m.texts) diff ??= compare(textsOnly(traces[i].ops), textsOnly(ops))
		}
	}
	if (!diff) pass++
	else {
		const k = diff.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, "#")
		fails.set(k, [...(fails.get(k) ?? []), `${m.label}: ${diff}`])
	}
})
console.log(`${pass}/${cases.length} match LaTeX (${reordered} with the points in another order)`)
for (const [k, l] of [...fails].sort((a, b) => b[1].length - a[1].length)) {
	console.log(`${l.length} × ${k}`)
	for (const x of l.slice(0, Number(process.env.TOP ?? 4))) console.log(`    ${x}`)
}
