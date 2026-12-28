// usage: SUITE=matrix|all|own|current|settings|labels [PART=i/n] [ONLY=regex] [KEYS=regex, for settings] [TOP=n] [OUT_DIR=dir] node --experimental-transform-types --import ../../tests/import/register.mjs dev/voltagecheck.ts
// Parts that run side by side (PART=0/20 …) need a folder of their own for LaTeX: OUT_DIR.
// Voltages, currents and labels of path components against LaTeX, as complete crosses instead of random samples
// (annotationcheck.ts), with the style and the convention as global defaults, like the app sets them. The whole drawing
// is compared: every subpath with its style, every text with its place, and + and - signs are told apart (they have the
// same size: math minus is made 0.01pt wider in LaTeX).
//   matrix:   representative components × style × convention × v position × v direction × mirror/invert × 9 angles
//   all:      every path component × style × convention × v position × v direction, 2 random placements each
//   own:      global style × the component's own style × convention × v direction
//   current:  convention × the app's current settings × voltage (none, default, <, >), as the app exports them
//   settings: each number of the Placement section (global, and own where the panel has it) × style × values
//   labels:   label/align × 24 angles × mirror/invert × side × gap
import * as generated from "../../../src/generated/ctikz/components.ts"
import { LIBRARY } from "../../../src/generated/ctikz/library.ts"
import { TEXTS } from "../../../src/generated/ctikz/texts.ts"
import {
	currentDefaults,
	drawCurrent,
	drawVoltage,
	placeLabel,
	placePath,
	SIGNS,
	voltageDefaults,
	voltageSetting,
} from "../../../src/scripts/ctikz/annotations.ts"
import type { TextPlacement, VoltageOptions } from "../../../src/scripts/ctikz/annotations.ts"
import { documentOptions, preparePathSymbol } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { Runtime, type Op, type TextMetrics } from "../../../src/scripts/ctikz/runtime.ts"
import { toRgb } from "../../../src/scripts/ctikz/color.ts"
import { textMatrix } from "../../../src/scripts/ctikz/texts.ts"
import { OUTER } from "../src/ir.ts"
import { runGenerated, runOracle, type Case } from "../src/oracle.ts"

if (process.env.BREAK) {
	// negative control: the check has to notice swapped signs
	const { plus, minus: m } = SIGNS
	Object.assign(SIGNS, { plus: m, minus: plus })
}
const suite = process.env.SUITE ?? "matrix"
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : /./
const onlyKeys = process.env.KEYS ? new RegExp(process.env.KEYS) : /./
const [part, parts] = (process.env.PART ?? "0/1").split("/").map(Number)
const fns = generated as unknown as Record<string, any>
const CM = 72.27 / 2.54
const TOL = 0.03
const FONT = { size: 10, baselineskip: 12 }
const STYLES = ["american", "european", "straight", "raised"] as const
const CONVENTIONS = ["noold", "old", "RP", "EF"]
const POSITIONS = ["", "^", "_"] as const
const DIRECTIONS = ["", ">", "<"] as const
const FLIPS = [
	[false, false],
	[true, false],
	[false, true],
	[true, true],
]
// open and short are components of their own in the app (LineBipoleComponent)
const paths = ["open", "short", ...LIBRARY.filter((c) => c.type === "path").map((c) => c.id)]
const REPRESENTATIVES = [
	"american resistor",
	"european resistor",
	"generic",
	"capacitor",
	"empty diode",
	"varistor",
	"empty thyristor",
	"empty triac",
	"battery",
	"battery1",
	"battery2",
	"solar",
	"american voltage source",
	"european voltage source",
	"sinusoidal voltage source",
	"dcvsource",
	"american controlled voltage source",
	"european controlled voltage source",
	"american current source",
	"european current source",
	"sinusoidal current source",
	"dcisource",
	"american controlled current source",
	"european controlled current source",
	"open",
	"short",
	"nullator",
	"norator",
	"oosourcetrans",
	"voltmeter",
	"smeter",
	"oscope",
	"qvprobe",
	"qiprobe",
	"tline",
	"cute inductor",
	"esource",
	"ammeter",
].filter((id) => paths.includes(id))

interface Test {
	name: string
	angle: number
	mirror: boolean
	invert: boolean
	style: VoltageOptions["style"]
	/** global style, if the component sets its own */
	global?: VoltageOptions["style"]
	convention: string
	/** undefined: no voltage */
	v?: { position: "" | "^" | "_"; direction: "" | ">" | "<"; own?: Record<string, number> }
	i?: { backward?: boolean; before?: boolean; below: boolean; distance?: number }
	defaults?: string[]
	l?: { align: "smart" | "rotate" | "straight"; below: boolean; distance: number }
	/** what the result is counted under */
	cell: string
}
let seed = 11
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]
// not close to whole degrees, where the rounding of PGF decides about the cut off decimals
const ANGLES = [0, 90, 180, 270, 30.4, 45, 136.7, 215.4, 299.6]
const tests: Test[] = []
const reps = REPRESENTATIVES
if (suite === "matrix") {
	for (const name of reps)
		for (const style of STYLES)
			for (const convention of CONVENTIONS)
				for (const position of POSITIONS)
					for (const direction of DIRECTIONS)
						for (const [mirror, invert] of FLIPS)
							for (const angle of ANGLES)
								tests.push({
									name,
									angle,
									mirror,
									invert,
									style,
									convention,
									v: { position, direction },
									i: { below: false },
									cell: `${style}|${convention}`,
								})
} else if (suite === "all") {
	for (const name of paths)
		for (const style of STYLES)
			for (const convention of CONVENTIONS)
				for (const position of POSITIONS)
					for (const direction of DIRECTIONS)
						for (let k = 0; k < 2; k++) {
							const [mirror, invert] = k ? pick(FLIPS) : [false, false]
							tests.push({
								name,
								angle: k ? pick(ANGLES) : 0,
								mirror,
								invert,
								style,
								convention,
								v: { position, direction },
								i: { below: false },
								cell: `${style}|${convention}`,
							})
						}
} else if (suite === "own") {
	for (const name of reps)
		for (const global of STYLES)
			for (const style of STYLES)
				for (const convention of CONVENTIONS)
					for (const direction of DIRECTIONS) {
						const [mirror, invert] = pick(FLIPS)
						tests.push({
							name,
							angle: pick(ANGLES),
							mirror,
							invert,
							style,
							global,
							convention,
							v: { position: pick(POSITIONS), direction },
							i: { below: false },
							cell: `${global}|${style}`,
						})
					}
} else if (suite === "current") {
	for (const name of reps)
		for (const convention of CONVENTIONS)
			for (const backward of [undefined, false, true])
				for (const before of [undefined, false, true])
					for (const below of [false, true])
						for (const direction of [undefined, ...DIRECTIONS])
							for (let k = 0; k < 3; k++) {
								const [mirror, invert] = pick(FLIPS)
								tests.push({
									name,
									angle: k ? pick(ANGLES) : 0,
									mirror,
									invert,
									style: pick(STYLES),
									convention,
									v: direction === undefined ? undefined : { position: pick(POSITIONS), direction },
									i: { backward, before, below },
									cell: `${convention}|v ${direction ?? "none"}`,
								})
							}
} else if (suite === "settings") {
	const values: Record<string, number[]> = {
		// up to the limits of the dialog (LIMITS in globalDefaultsDialog.ts)
		"voltage/shift": [-10, -0.5, 0, 0.7, 10],
		"voltage/distance from node": [0, 0.2, 0.8, 0.99],
		"voltage/distance from line": [0, 0.03, 0.2, 5],
		"voltage/bump a": [0.1, 0.5, 2.5, 10],
		"voltage/bump b": [0, 0.5, 3, 10],
		"voltage/european label distance": [-10, 0, 0.5, 3, 10],
		"voltage/american label distance": [-10, 0, 0.5, 3, 10],
		"voltage/straight label distance": [-10, 0, 0.5, 3, 10],
		"current/distance": [0, 0.2, 0.9, 1],
		"current arrow scale": [4, 7, 100],
	}
	const names = paths
	for (const name of names)
		for (const [key, list] of Object.entries(values).filter(([key]) => onlyKeys.test(key)))
			for (const value of list)
				for (const style of STYLES)
					for (const own of [false, true]) {
						const ownKey =
							key === "voltage/bump b" ? voltageSetting(name, "bump b").key
							: key === "voltage/distance from node" ? voltageSetting(name, "distance from node").key
							: key
						if (
							own &&
							![
								"voltage/shift",
								"voltage/distance from node",
								"voltage/bump b",
								"current/distance",
							].includes(key)
						)
							continue
						const [mirror, invert] = pick(FLIPS)
						const isCurrent = key === "current/distance"
						tests.push({
							name,
							angle: pick(ANGLES),
							mirror,
							invert,
							style,
							convention: pick(CONVENTIONS),
							v: {
								position: pick(POSITIONS),
								direction: pick(DIRECTIONS),
								own: own && !isCurrent ? { [ownKey]: value } : undefined,
							},
							i: { below: false, distance: own && isCurrent ? value : undefined },
							// own: the global default has another value, which the component's own one has to win over
							defaults:
								own ? [`${key}=${list[(list.indexOf(value) + 1) % list.length]}`] : [`${key}=${value}`],
							cell: `${key}=${value} (${own ? "own" : "global"})|${style}`,
						})
					}
} else {
	for (const name of reps)
		for (const align of ["smart", "rotate", "straight"] as const)
			for (const angle of [
				0, 3, 10, 15, 25, 30, 45, 65, 72, 84, 90, 97, 120, 135, 160, 180, 200, 225, 250, 270, 290, 315, 340,
				357,
			])
				for (const [mirror, invert] of FLIPS)
					for (const below of [false, true])
						for (const distance of [0, 0.15])
							tests.push({
								name,
								angle: angle % 45 ? angle + 0.3 : angle,
								mirror,
								invert,
								style: "european",
								convention: "noold",
								l: { align, below, distance },
								cell: `${align}|${angle}`,
							})
}
// the app has no voltage for a short
for (const t of tests) if (t.name === "short") t.v = undefined
const mine = tests.filter((t, i) => only.test(t.name) && Math.floor(i / 200) % parts === part)

const WIDTHS = { v: 31, i: 32, l: 33 }
const box = (key: keyof typeof WIDTHS, text: string) => `{\\hbox to ${WIDTHS[key]}pt{${text}\\hss}}`
const endOf = (t: Test): [number, number] => [
	Number((4 * Math.cos((t.angle * Math.PI) / 180)).toFixed(4)),
	Number((4 * Math.sin((t.angle * Math.PI) / 180)).toFixed(4)),
]
/** as the app writes them: CircuiTikZ's values with the package options aren't stored */
const defaultsOf = (t: Test) => [
	...((t.global ?? t.style) !== "european" ? [`voltage=${t.global ?? t.style}`] : []),
	...(t.convention !== "noold" ? [`voltage dir=${t.convention}`] : []),
	...(t.l && t.l.align !== "smart" ? [`label/align=${t.l.align}`] : []),
	...(t.defaults ?? []),
]
const place = (t: Test) => ({ mirror: t.mirror, invert: t.invert, scale: 1, voltageConvention: t.convention })
function pathOf(t: Test) {
	documentOptions.defaults = defaultsOf(t).join(", ")
	const [x, y] = endOf(t)
	return placePath(t.name, [], { x: x * CM, y: y * CM }, place(t))!
}
/** the same code as buildTikzAnnotations of currentable.ts */
function currentKey(t: Test): string {
	const path = pathOf(t)
	const backwardV = t.v !== undefined && voltageDefaults(path, t.v).backward
	const defaults = currentDefaults(path, backwardV)
	const backward = t.i!.backward ?? defaults.backward
	const before = t.i!.before ?? defaults.before
	const { below } = t.i!
	const side = below ? "_" : "^"
	const direction = backward ? "<" : ">"
	if (before != defaults.before || backward != defaults.backward)
		return "i" + (before ? direction + side : side + direction)
	return below != defaults.below ? "i" + side : "i"
}
const MARK =
	'\\mathcode`\\-="8000 \\begingroup\\lccode`\\~=`\\-\\lowercase{\\endgroup\\def~{\\mathchar"2200 \\kern0.01pt }}'
const cases: Case[] = mine.map((t) => {
	const keys = [t.name]
	if (t.mirror) keys.push("mirror")
	if (t.invert) keys.push("invert")
	if (t.l) {
		keys.push(`l${t.l.below ? "_" : ""}=${box("l", "$R_1$")}`)
		if (t.l.distance) keys.push(`label distance=${t.l.distance}cm`)
	}
	if (t.v) {
		keys.push(`v${t.v.position}${t.v.direction}=${box("v", "$v_g$")}`)
		for (const [k, v] of Object.entries(t.v.own ?? {})) keys.push(`${k}=${v}`)
		if (t.global) keys.push(`voltage=${t.style}`)
	}
	if (t.i) {
		keys.push(`${currentKey(t)}=${box("i", "$i$")}`)
		if (t.i.distance !== undefined) keys.push(`current/distance=${t.i.distance}`)
	}
	const defaults = defaultsOf(t)
	return {
		shape: "",
		params: {},
		code: `${MARK}\\ctikzset{${documentOptions.package}}${defaults.length ? `\\ctikzset{${defaults.join(", ")}}` : ""}\\draw (0,0) to[${keys.join(", ")}] (${endOf(t).join()});`,
	}
})

type Traced = Extract<Op, { op: "text" }> & { size: TextMetrics }
interface Piece {
	ops: string
	p: number[]
	style: string
}
/** subpaths which draw something, with the style they are drawn with */
function pieces(ops: Op[]): Piece[] {
	const out: Piece[] = []
	let current: { ops: string; p: number[] }[] = []
	for (const o of ops) {
		// a line after \pgfusepath without a moveto (qgenerator) is a move
		if (o.op === "M" || (o.op === "L" && !current.length)) current.push({ ops: "M", p: [...o.p] })
		else if (o.op === "use") {
			const modes = o.mode.split(",").filter((m) => m !== "clip")
			// the trace has "r,g,b", the app xcolor's expressions
			const color = (c: string) =>
				(/^\d[\d.,]*$/.test(c) ? c.split(",").map(Number)
				: [".", "initial", "document"].includes(c) ? [0, 0, 0]
				: toRgb(c, [0, 0, 0])
				)
					.map((x) => x.toFixed(2))
					.join()
			const style = modes
				.map((m) => (m === "stroke" ? `stroke ${o.lw.toFixed(1)} ${color(o.stroke)}` : `fill ${color(o.fill)}`))
				.join("+")
			if (modes.length) out.push(...current.filter((c) => c.ops !== "M").map((c) => ({ ...c, style })))
			current = []
		} else if (o.op !== "text") {
			const last = current[current.length - 1]
			last.ops += o.op
			if ("p" in o) last.p.push(...o.p)
		}
	}
	return out
}
const near = (a: number[], b: number[], tol = TOL) =>
	a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < tol)
const show = (p: number[]) => p.map((x) => x.toFixed(2)).join(" ")

/** the app's symbol with its leads, in canvas coordinates (as pathcheck.ts) */
function drawSymbol(t: Test): Op[] {
	documentOptions.defaults = defaultsOf(t).join(", ")
	const end = endOf(t).map((x) => x * CM) as [number, number]
	const direction = (Math.atan2(end[1], end[0]) * 180) / Math.PI
	const symbol = preparePathSymbol(t.name, [], null, { ...place(t), direction })!
	const [sx, sy] = [t.invert ? -1 : 1, t.mirror ? -1 : 1]
	const [c, s] = [Math.cos((direction * Math.PI) / 180), Math.sin((direction * Math.PI) / 180)]
	const outer = [c * sx, s * sx, -s * sy, c * sy]
	const mid = [end[0] / 2, end[1] / 2]
	const body = runGenerated(fns[`${symbol.id}_draw`], {
		...(symbol.params as Case["params"]),
		...Object.fromEntries(OUTER.map((k, i) => [k, outer[i]])),
	})
	for (const o of body) {
		if ("p" in o)
			for (let i = 0; i < o.p.length; i += 2) {
				o.p[i] += mid[0]
				o.p[i + 1] += mid[1]
			}
		if (o.op === "text") {
			o.m[4] += mid[0]
			o.m[5] += mid[1]
		}
	}
	if (t.name === "open") return body
	const path = pathOf(t)
	const rt = new Runtime()
	rt.moveto(0, 0)
	rt.lineto(path.nodeStart.x, path.nodeStart.y)
	rt.moveto(path.nodeEnd.x, path.nodeEnd.y)
	rt.lineto(...end)
	rt.usePath("stroke")
	return [...body, ...rt.ops]
}
const minus = (text: string) => (text.match(/-/g) ?? []).length

function check(t: Test, trace: ReturnType<typeof runOracle>[number]): string[] {
	if (trace.error) return [`LaTeX error: ${trace.error}`]
	const errors: string[] = []
	const texts = trace.ops.filter((o) => o.op === "text") as Traced[]
	const used = new Set<Traced>()
	const label = (key: keyof typeof WIDTHS) => {
		const x = texts.find((x) => Math.abs(x.size.w - WIDTHS[key]) < 0.005)!
		used.add(x)
		return x
	}
	const placed = (key: keyof typeof WIDTHS, p: TextPlacement) => {
		const r = (p.rotation * Math.PI) / 180
		const m = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), p.x, p.y]
		if (!near(label(key).m, m)) errors.push(`${key} label: LaTeX ${show(label(key).m)}, app ${show(m)}`)
	}
	const ops = drawSymbol(t)
	const path = pathOf(t)
	if (t.v) {
		const options = { style: t.style, position: t.v.position, direction: t.v.direction, settings: t.v.own ?? {} }
		const voltage = drawVoltage(path, options, label("v").size, FONT)
		placed("v", voltage.label)
		ops.push(...voltage.ops)
	}
	if (t.i) {
		const backward = t.v !== undefined && voltageDefaults(path, t.v).backward
		const current = drawCurrent(path, t.i, backward, label("i").size, FONT)
		placed("i", current.label)
		ops.push(...current.ops)
	}
	if (t.l) placed("l", placeLabel(path, { ...t.l, distance: t.l.distance * CM }, label("l").size, FONT))
	const theirs = pieces(trace.ops)
	for (const p of pieces(ops)) {
		const i = theirs.findIndex((q) => q.ops === p.ops && q.style === p.style && near(q.p, p.p))
		if (i >= 0) theirs.splice(i, 1)
		else {
			// arrow tips and rectangles may run the other way round
			const points = (x: number[]) => Array.from({ length: x.length / 2 }, (_, k) => [x[2 * k], x[2 * k + 1]])
			const j = theirs.findIndex(
				(q) =>
					q.style === p.style &&
					q.p.length === p.p.length &&
					points(p.p).every((a) => points(q.p).some((b) => near(a, b))) &&
					points(q.p).every((a) => points(p.p).some((b) => near(a, b)))
			)
			if (j >= 0) theirs.splice(j, 1)
			else errors.push(`app only: ${p.style} ${p.ops} ${show(p.p)}`)
		}
	}
	for (const q of theirs)
		if (q.p.some((x, i) => Math.abs(x - q.p[i % 2]) > 0.01))
			errors.push(`LaTeX only: ${q.style} ${q.ops} ${show(q.p)}`)
	const signs = texts.filter((x) => !used.has(x))
	for (const o of ops) {
		if (o.op !== "text" || !o.text) continue
		const size = TEXTS[o.text]
		if (!size) {
			errors.push(`text ${o.text} has no size`)
			continue
		}
		const i = signs.findIndex(
			(x) =>
				near(textMatrix({ ...x }, x.size), textMatrix({ ...o }, size)) &&
				Math.abs(x.size.w - size.w - 0.01 * minus(o.text)) < 0.004
		)
		if (i >= 0) signs.splice(i, 1)
		else errors.push(`app only: text ${o.text} at ${show(textMatrix({ ...o }, size))}`)
	}
	for (const x of signs) errors.push(`LaTeX only: text w ${x.size.w} at ${show(x.m)}`)
	return errors
}
const traces = Array.from({ length: Math.ceil(cases.length / 1500) }, (_, i) =>
	runOracle(cases.slice(i * 1500, (i + 1) * 1500))
).flat()
const fails = new Map<string, string[]>()
const count: Record<string, number> = { tests: 0, pass: 0 }
mine.forEach((t, i) => {
	const errors = check(t, traces[i])
	count.tests++
	count[`${t.cell}|n`] = (count[`${t.cell}|n`] ?? 0) + 1
	if (!errors.length) {
		count.pass++
		count[`${t.cell}|ok`] = (count[`${t.cell}|ok`] ?? 0) + 1
		return
	}
	const k = `${t.name}: ${errors
		.map((e) => e.replace(/-?\d+(\.\d+)?/g, "#"))
		.sort()
		.join(" ; ")
		.slice(0, 200)}`
	fails.set(k, [...(fails.get(k) ?? []), `${cases[i].code!.replace(MARK, "")} => ${errors.join(" ; ")}`])
})
console.log(count.pass, "/", count.tests)
for (const [k, l] of [...fails].sort((a, b) => b[1].length - a[1].length).slice(0, 40)) {
	console.log(`${l.length} × ${k}`)
	for (const x of l.slice(0, Number(process.env.TOP ?? 2))) console.log("    " + x)
}
