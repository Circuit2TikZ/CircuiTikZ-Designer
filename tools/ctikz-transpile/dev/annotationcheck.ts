// usage: [ONLY=regex] [N=count] [TOP=n] node dev/annotationcheck.ts
// Compares the app's voltages, currents and labels (src/scripts/ctikz/annotations.ts) with LaTeX's
// `\draw (a) to[…, v=…, i=…, l=…] (b);`: all path components of the app, and N random combinations of direction,
// mirror, invert, scale, line width, class scale, style, convention and settings for a few components.
import { LIBRARY } from "../../../src/generated/ctikz/library.ts"
import { OPTIONS, SHAPE_CLASSES } from "../../../src/generated/ctikz/options.ts"
import {
	drawCurrent,
	drawVoltage,
	placeLabel,
	placePath,
	voltageDefaults,
	voltageSetting,
} from "../../../src/scripts/ctikz/annotations.ts"
import type { VoltageOptions, TextPlacement } from "../../../src/scripts/ctikz/annotations.ts"
import { documentOptions } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import type { Op, TextMetrics } from "../../../src/scripts/ctikz/runtime.ts"
import { runOracle, type Case } from "../src/oracle.ts"

const names = LIBRARY.filter((component) => component.type === "path").map((component) => component.id)
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : /./
const CM = 72.27 / 2.54
const TOLERANCE = 0.03
const FONT = { size: 10, baselineskip: 12 }

let seed = 7
const random = () => {
	seed = (seed * 1103515245 + 12345) % 2147483648
	return seed / 2147483648
}
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]

interface Test {
	name: string
	end: [number, number]
	mirror: boolean
	invert: boolean
	scale: number
	lineWidth: number
	/** of the class of the component, e.g. `resistors/scale` */
	classScale: number
	convention: string
	voltage: VoltageOptions
	current: { text: string; backward?: boolean; before?: boolean; below: boolean; distance: number }
	align: "smart" | "rotate" | "straight"
	labelBelow: boolean
	labelDistance: number
}

// `i` followed by these characters: backward, before, below (undefined: the default of the component)
const CURRENTS: [string, boolean | undefined, boolean | undefined, boolean][] = [
	["^>", false, false, false],
	["_>", false, false, true],
	[">^", false, true, false],
	[">_", false, true, true],
	["^<", true, false, false],
	["_<", true, false, true],
	["<^", true, true, false],
	["<_", true, true, true],
	["_", undefined, undefined, true],
	["^", undefined, undefined, false],
]

function randomTest(name: string): Test {
	// not close to whole degrees, where the rounding of PGF decides about the cut off decimals
	const angle = pick([
		0, 0, 45, 90, 135, 180, 225, 270, 315, 3, 17, 25, 60, 75, 84, 93, 100, 130, 150, 178, 200, 260, 280, 350,
	])
	const tilt = angle % 45 ? 0.3 : 0
	const length = 3 + 2 * random()
	const point = (f: (x: number) => number) => Number((length * f(((angle + tilt) * Math.PI) / 180)).toFixed(4))
	const [text, backward, before, below] = pick(CURRENTS)
	const settings: Record<string, number> = {}
	if (random() < 0.3) settings["voltage/shift"] = pick([-0.5, 0.5, 1.5])
	// also the key which the component ignores, if it has its own value
	for (const [setting, values] of [
		["bump b", [0.5, 1, 3]],
		["distance from node", [0.2, 0.8]],
	] as const) {
		if (random() < 0.15) settings[`voltage/${setting}`] = pick(values)
		if (random() < 0.3) settings[voltageSetting(name, setting).key] = pick(values)
	}
	return {
		name,
		end: [point(Math.cos), point(Math.sin)],
		mirror: random() < 0.4,
		invert: random() < 0.4,
		scale: pick([1, 1, 0.7, 1.5]),
		lineWidth: pick([0.4, 0.4, 1, 2]),
		classScale: pick([1, 1, 0.6, 1.3]),
		convention: pick(["noold", "old", "EF", "RP"]),
		voltage: {
			style: pick(["american", "raised", "european", "straight"]),
			position: pick(["", "^", "_"]),
			direction: pick(["", ">", "<"]),
			settings,
		},
		current: { text, backward, before, below, distance: pick([0.5, 0.5, 0.2, 0.9]) },
		align: pick(["smart", "rotate", "straight"]),
		labelBelow: random() < 0.5,
		labelDistance: pick([0, 0, 0.1, -0.05]),
	}
}

const tests = [
	...names.flatMap((name) => [randomTest(name), randomTest(name), randomTest(name)]),
	...Array.from({ length: Number(process.env.N ?? 1200) }, () =>
		randomTest(
			pick([
				"european resistor",
				"american resistor",
				"empty diode",
				"battery1",
				"european voltage source",
				"american voltage source",
				"american controlled voltage source",
				"american current source",
				"european current source",
				"open",
				"open",
				"short",
				"short",
				"cute open switch",
				"smeter",
				"european resistor",
				"memristor",
				"varistor",
				"empty thyristor",
			])
		)
	),
].filter((t) => only.test(t.name))

// boxes with these widths, to find the labels in the trace
const WIDTHS = { v: 31, i: 32, l: 33 }
const box = (key: keyof typeof WIDTHS, text: string) => `{\\hbox to ${WIDTHS[key]}pt{${text}\\hss}}`
const classScale = (t: Test) => {
	const name = SHAPE_CLASSES[OPTIONS.handlers[`/tikz/${t.name}`]?.path ?? ""]
	return name && t.classScale !== 1 ? `${name}/scale=${t.classScale}` : ""
}
const cases: Case[] = tests.flatMap((t) => {
	const keys = [t.name]
	if (t.mirror) keys.push("mirror")
	if (t.invert) keys.push("invert")
	if (t.scale !== 1) keys.push(`/tikz/circuitikz/bipoles/length=${t.scale * 1.4}cm`)
	const { position, direction, style, settings } = t.voltage
	const annotations = [
		`l${t.labelBelow ? "_" : ""}=${box("l", "$R_1$")}`,
		`label distance=${t.labelDistance}cm`,
		`v${position}${direction}=${box("v", "$v_g$")}`,
		...Object.entries(settings).map(([k, v]) => `${k}=${v}`),
		`voltage=${style}`,
		`i${t.current.text}=${box("i", "$i$")}`,
		`current/distance=${t.current.distance}`,
	]
	const doc = `${documentOptions.package}, voltage dir=${t.convention}, label/align=${t.align}, ${classScale(t)}`
	const code = (list: string[]) =>
		`\\ctikzset{${doc}}\\draw[line width=${t.lineWidth}pt] (0,0) to[${list.join(", ")}] (${t.end.join()});`
	return [
		{ shape: "", params: {}, code: code([...keys, ...annotations]) },
		{ shape: "", params: {}, code: code(keys) },
	]
})

type Traced = Extract<Op, { op: "text" }> & { size: TextMetrics }
const textsOf = (ops: Op[]) => ops.filter((o) => o.op === "text") as Traced[]
const near = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < TOLERANCE)
const show = (p: number[]) => p.map((x) => x.toFixed(2)).join(" ")

/** The points of each path, in pieces which start with a move */
const pieces = (ops: Op[]): number[][] => {
	const out: number[][] = []
	for (const o of ops) {
		if (o.op === "M") out.push([...o.p])
		else if ("p" in o) out[out.length - 1].push(...o.p)
	}
	return out
}

// more at once is too much for TeX's memory
const traces = Array.from({ length: Math.ceil(cases.length / 1500) }, (_, i) =>
	runOracle(cases.slice(i * 1500, (i + 1) * 1500))
).flat()
const segments = (ops: Op[]) => ops.filter((o) => o.op === "L" || o.op === "C").length
const fails = new Map<string, string[]>()
let pass = 0
tests.forEach((t, index) => {
	const [trace, plain] = [traces[2 * index], traces[2 * index + 1]]
	const errors: string[] = []
	const error = trace.error ?? plain.error
	if (error) errors.push(`LaTeX error: ${error}`)
	else {
		const to = { x: t.end[0] * CM, y: t.end[1] * CM }
		documentOptions.defaults = classScale(t)
		const path = placePath(t.name, [], to, {
			mirror: t.mirror,
			invert: t.invert,
			scale: t.scale,
			lineWidth: t.lineWidth,
			voltageConvention: t.convention,
		})
		if (!path) errors.push("not modelled")
		else {
			const texts = textsOf(trace.ops)
			const label = (key: keyof typeof WIDTHS) => texts.find((x) => Math.abs(x.size.w - WIDTHS[key]) < 0.01)!
			const place = (key: keyof typeof WIDTHS, p: TextPlacement) => {
				const r = (p.rotation * Math.PI) / 180
				const mine = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), p.x, p.y]
				if (!near(label(key).m, mine)) errors.push(`${key} label: ${show(label(key).m)} vs ${show(mine)}`)
			}
			const voltage = drawVoltage(path, t.voltage, label("v").size, FONT)
			const { backward } = voltageDefaults(path, t.voltage)
			const current = drawCurrent(path, t.current, path.isVoltage && backward, label("i").size, FONT)
			place("v", voltage.label)
			place("i", current.label)
			place(
				"l",
				placeLabel(
					path,
					{ align: t.align, below: t.labelBelow, distance: t.labelDistance * CM },
					label("l").size,
					FONT
				)
			)
			// each line and sign is somewhere in LaTeX's drawing
			const theirs = pieces(trace.ops)
			for (const [key, ops] of [
				["v", voltage.ops],
				["i", current.ops],
			] as const) {
				for (const p of pieces(ops))
					if (!theirs.some((q) => near(q, p)))
						errors.push(`${key} line: ${show(p)} is not in LaTeX's drawing`)
				for (const s of textsOf(ops))
					if (!texts.some((x) => near(x.m, s.m)))
						errors.push(`${key} sign: ${s.text} ${show(s.m)} is not in LaTeX's drawing`)
			}
			// and LaTeX draws nothing else
			const mine = [...voltage.ops, ...current.ops]
			const more = [segments(trace.ops) - segments(plain.ops), texts.length - textsOf(plain.ops).length - 3]
			const expected = [segments(mine), textsOf(mine).length]
			if (more.join() !== expected.join()) errors.push(`lines and signs: ${more} vs ${expected}`)
		}
	}
	if (!errors.length) pass++
	for (const e of errors) {
		const kind = e.replace(/-?\d+(\.\d+)?/g, "#")
		fails.set(kind, [...(fails.get(kind) ?? []), `${JSON.stringify(t)}\n        ${e}`])
	}
})
console.log(`${pass}/${tests.length} match LaTeX`)
for (const [kind, list] of [...fails].sort((a, b) => b[1].length - a[1].length)) {
	console.log(`${list.length} × ${kind}`)
	for (const x of list.slice(0, Number(process.env.TOP ?? 2))) console.log(`    ${x}`)
}
