// usage: [ONLY=regex] [KEYS=regex] [TOP=n] node --experimental-transform-types --import ../../tests/import/register.mjs dev/defaultscheck.ts
// Compares the app's drawing under global defaults (the Global defaults dialog: class scale/thickness/fill, document
// numbers, on/off options, style choices) with LaTeX's `\ctikzset{…}`, for every component that one of them affects.
// Each pair is checked in two forms:
//   global: documentOptions.defaults in the app, `\ctikzset{key=value}` before the component in LaTeX
//   kept:   the key written into the component (keepLook.ts, as after a paste into a tab with other defaults), in
//           the app and as the export writes it (`to[R, resistors/scale=2]`), which also has to draw like `global`
// A component that keepLook leaves alone has to be drawn the same as without the key (else keepLook misses a key).
import * as generated from "../../../src/generated/ctikz/components.ts"
import { DEFAULTS } from "../../../src/generated/ctikz/components.ts"
import { LIBRARY } from "../../../src/generated/ctikz/library.ts"
import { OPTIONS } from "../../../src/generated/ctikz/options.ts"
import { pinsOf } from "../../../src/scripts/ctikz/library.ts"
import { keepLook } from "../../../src/scripts/ctikz/keepLook.ts"
import {
	classOf,
	documentOptions,
	prepareNode,
	preparePathSymbol,
	preparePole,
} from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { isKnownDefault, offValue, tikzOption } from "../../../src/scripts/ctikz/optionSwitches.ts"
import { Runtime, type Op } from "../../../src/scripts/ctikz/runtime.ts"
import { choiceValues, circuitikzChoiceValue, STYLE_CHOICES } from "../../../src/scripts/ctikz/styleChoices.ts"
import { parseOption, type OptionValue } from "../../../src/scripts/save/legacyOptions.ts"
import { OUTER } from "../src/ir.ts"
import { compare, runGenerated, runOracle, unordered, type Case } from "../src/oracle.ts"

const only = process.env.ONLY ? new RegExp(process.env.ONLY) : undefined
const onlyKeys = process.env.KEYS ? new RegExp(process.env.KEYS) : undefined
const fns = generated as unknown as Record<string, any>
const CM = 72.27 / 2.54
const POLES = ["ocirc", "circ"]
const FILL = "rgb,255:red,30;green,140;blue,200"

// --- the defaults the dialog offers, each with a value other than CircuiTikZ's --------------------------------- //
const settings: [string, OptionValue][] = []
const add = (key: string, value: OptionValue) => {
	if (isKnownDefault(key, value) && !settings.some(([k, v]) => k === key && v === value)) settings.push([key, value])
}
const classes = new Set(
	LIBRARY.map((c) => classOf(c.type as "node" | "path", c.id, []) ?? "default").filter((c) => c !== undefined)
)
classes.add("default")
for (const name of classes) {
	if (typeof DEFAULTS[`${name}/scale`] === "number") add(`${name}/scale`, 1.6)
	if (typeof DEFAULTS[`${name}/thickness`] === "number") add(`${name}/thickness`, 3.5)
	if (DEFAULTS[`${name}/fill`] !== undefined) add(`${name}/fill`, FILL)
}
for (const key of ["bipoles/thickness", "tripoles/thickness", "quadpoles/thickness", "multipoles/thickness"])
	add(key, 3.5)
add("nodes width", 0.1)
add("open poles fill", FILL)
for (const option of LIBRARY.flatMap((c) => [...c.options, ...c.choices.flatMap((choice) => choice.options)])) {
	const off = offValue(option.name)
	if (off !== undefined) add(parseOption(option.name)[0], !off)
}
for (const { key } of STYLE_CHOICES)
	for (const value of choiceValues(key)) if (value !== circuitikzChoiceValue(key)) add(key, value)

// A style that declares a shape again changes it for the rest of the LaTeX document, also outside the group of its
// case (`european xnor style=direct`): every case starts with the default of those styles
const RESET = Object.entries(OPTIONS.handlers)
	.filter(([key, handler]) => handler.shapes && key.endsWith("/default"))
	.map(([key]) => `\\pgfkeys{${key}}`)
	.join("")

// --- the cases ------------------------------------------------------------------------------------------------- //
type Pair = { type: "node" | "path"; id: string; key: string; value: OptionValue; kept: boolean; own: string }
const pairs: Pair[] = []
const cases: Case[] = []
const ctikzValue = (value: OptionValue) => (typeof value === "string" && value.includes(",") ? `{${value}}` : value)
for (const component of LIBRARY) {
	if (only && !only.test(component.id)) continue
	const type = component.type as "node" | "path"
	for (const [key, value] of settings) {
		if (onlyKeys && !onlyKeys.test(key)) continue
		const saved = {
			type,
			id: component.id,
			...(type === "path" ? { poles: { start: POLES[0], end: POLES[1] } } : {}),
		}
		const options = (keepLook([saved], { [key]: value }, {}).components[0] as { options?: object }).options ?? {}
		const kept = key in options
		// the components a key can't affect are left out, but a sample of them checks that keepLook misses none
		if (!kept && !sample(component.id, key)) continue
		const own = tikzOption(key, value, type === "node")
		const setting = value === true ? key : `${key}=${ctikzValue(value)}`
		const draw = (extra: string) =>
			type === "node" ?
				`\\node[${[component.id, extra].filter(Boolean).join(", ")}] (n) at (0,0) {};`
			:	`\\draw (0,0) to[${[component.id, extra, `bipole nodes={${POLES[0]}}{${POLES[1]}}`].filter(Boolean).join(", ")}] (3,1);`
		const anchors = type === "node" ? ["north east", "west", ...pinsOf(component, [])] : []
		const pkg = `\\ctikzset{${documentOptions.package}}${RESET}`
		pairs.push({ type, id: component.id, key, value, kept, own })
		cases.push({ shape: "", params: {}, anchors, code: `${pkg}\\ctikzset{${setting}}${draw("")}` })
		cases.push({ shape: "", params: {}, anchors, code: `${pkg}${draw(kept ? own : "")}` })
	}
}

/** Two of 50 keys a component doesn't read, the same on every run */
function sample(id: string, key: string): boolean {
	let h = 0
	for (const ch of id + key) h = (h * 31 + ch.charCodeAt(0)) | 0
	return Math.abs(h) % 50 < 2
}

// --- the app's drawing ----------------------------------------------------------------------------------------- //
function drawNode(
	id: string,
	options: string[]
): { ops: Op[]; anchor: (name: string) => { x: number; y: number } } | string {
	const node = prepareNode(id, options, null, { rotation: 0, scaleX: 1, scaleY: 1 })
	if (!node) return "not drawn"
	const params = {
		...(node.params as Case["params"]),
		...Object.fromEntries(OUTER.map((k, j) => [k, [1, 0, 0, 1][j]])),
	}
	return { ops: runGenerated(fns[`${node.id}_draw`], params), anchor: (name) => node.anchor(() => undefined, name) }
}

function drawPath(id: string, options: string[], poleSettings: string): Op[] | string {
	const end: [number, number] = [3 * CM, 1 * CM]
	const direction = (Math.atan2(1, 3) * 180) / Math.PI
	const symbol = preparePathSymbol(id, options, null, {
		direction,
		mirror: false,
		invert: false,
		scale: 1,
		voltageConvention: "noold",
	})
	if (!symbol) return "not drawn"
	const [c, s] = [Math.cos((direction * Math.PI) / 180), Math.sin((direction * Math.PI) / 180)]
	const outer = [c, s, -s, c]
	const mid: [number, number] = [end[0] / 2, end[1] / 2]
	const place = (ops: Op[], [x, y]: [number, number]) => {
		for (const o of ops) {
			const points = "p" in o ? o.p : []
			for (let i = 0; i < points.length; i += 2) {
				points[i] += x
				points[i + 1] += y
			}
			if (o.op === "use")
				for (const k of ["stroke", "fill"] as const)
					if ([".", "initial", "document"].includes(o[k])) o[k] = "black"
		}
		return ops
	}
	const body = runGenerated(fns[`${symbol.id}_draw`], {
		...(symbol.params as Case["params"]),
		...Object.fromEntries(OUTER.map((k, i) => [k, outer[i]])),
	})
	const leadEnd = (anchor: string): [number, number] => {
		const a = symbol.anchor(() => undefined, anchor)
		return [outer[0] * a.x + outer[2] * a.y + mid[0], outer[1] * a.x + outer[3] * a.y + mid[1]]
	}
	const [first, second] = symbol.pathAnchors
	const rt = new Runtime()
	rt.moveto(0, 0)
	rt.lineto(...leadEnd(first))
	rt.moveto(...leadEnd(second))
	rt.lineto(...end)
	rt.usePath("stroke")
	const poles = POLES.flatMap((pole, i) => {
		const prepared = preparePole(pole, null, 1, poleSettings)
		return prepared ?
				place(runGenerated(fns[`${prepared.id}_draw`], prepared.params as Case["params"]), i ? end : [0, 0])
			:	[]
	})
	return [...place(body, mid), ...poles, ...rt.ops].filter((o) => o.op !== "text")
}

/** Without texts, and without the moves of \drawpoles, which draw nothing */
const traced = (ops: Op[]) =>
	ops.filter((o, i) => o.op !== "text" && !(o.op === "M" && ops[i + 1]?.op === "M" && i > ops.length - 9))

function check(pair: Pair, trace: (typeof traces)[number], defaults: string, options: string[]): string | undefined {
	if (trace.error) return `LaTeX error: ${trace.error}`
	documentOptions.defaults = defaults
	try {
		if (pair.type === "node") {
			const node = drawNode(pair.id, options)
			if (typeof node === "string") return node
			const ops = node.ops.filter((o) => o.op !== "text")
			const want = trace.ops.filter((o) => o.op !== "text")
			let diff = compare(want, ops)
			if (diff && !compare(unordered(want), unordered(ops), 0.02)) diff = undefined
			for (const [name, at] of trace.anchors) {
				try {
					const p = node.anchor(name)
					if (Math.hypot(p.x - at.x, p.y - at.y) > 0.015)
						diff ??= `anchor ${name}: ${at.x},${at.y} vs ${p.x},${p.y}`
				} catch {
					diff ??= `no anchor ${name}`
				}
			}
			return diff
		}
		const ops = drawPath(pair.id, options, options.join(", "))
		if (typeof ops === "string") return ops
		const diff = compare(traced(trace.ops), ops)
		return diff && compare(unordered(trace.ops), unordered(ops), 0.02) ? diff : undefined
	} finally {
		documentOptions.defaults = ""
	}
}

/** A LaTeX trace as the app's ops, to compare two traces: the colors in a form toRgb reads */
const asDrawn = (ops: Op[]): Op[] =>
	ops.map((o) => {
		const rgb = (c: string) =>
			`rgb(${c
				.split(",")
				.map((v) => Number(v) * 255)
				.join(",")})`
		if (o.op === "use") return { ...o, stroke: rgb(o.stroke), fill: rgb(o.fill) }
		if (o.op === "text") return { ...o, fill: rgb(o.fill) }
		return o
	})

const traces = runOracle(cases)
const fails = new Map<string, string[]>()
const count = { global: 0, kept: 0, same: 0, untouched: 0, keptPairs: 0 }
pairs.forEach((pair, i) => {
	const [global, local] = [traces[2 * i], traces[2 * i + 1]]
	const setting = pair.value === true ? pair.key : `${pair.key}=${pair.value}`
	const label = `${pair.id} + ${setting}`
	const fail = (what: string, diff: string) => {
		const k = `${what}: ${diff.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, "#")}`
		fails.set(k, [...(fails.get(k) ?? []), `${label}: ${diff}`])
	}
	const diffGlobal = check(pair, global, setting.replace(/=(.*,.*)$/, "={$1}"), [])
	if (diffGlobal) fail("global", diffGlobal)
	else count.global++
	if (pair.kept) {
		count.keptPairs++
		const diffKept = check(pair, local, "", [pair.own])
		if (diffKept) fail("kept", diffKept)
		else count.kept++
		// the export with the key in the component draws like the \ctikzset
		const diffSame = local.error ? `LaTeX error: ${local.error}` : compare(global.ops, asDrawn(local.ops))
		if (diffSame) fail("export differs from \\ctikzset", diffSame)
		else count.same++
	} else {
		// keepLook leaves it alone: the key mustn't change the drawing
		const diffNone = local.error ? `LaTeX error: ${local.error}` : compare(global.ops, asDrawn(local.ops))
		if (diffNone) fail("keepLook misses it", diffNone)
		else count.untouched++
	}
})
const unkept = pairs.length - count.keptPairs
console.log(
	`${settings.length} settings, ${pairs.length} pairs (${count.keptPairs} affected, ${unkept} samples not affected)`
)
console.log(`global: ${count.global}/${pairs.length} match LaTeX`)
console.log(
	`kept:   ${count.kept}/${count.keptPairs} match LaTeX, export like \\ctikzset: ${count.same}/${count.keptPairs}`
)
console.log(`not affected and drawn the same: ${count.untouched}/${unkept}`)
for (const [k, l] of [...fails].sort((a, b) => b[1].length - a[1].length)) {
	console.log(`${l.length} × ${k}`)
	for (const x of l.slice(0, Number(process.env.TOP ?? 4))) console.log(`    ${x}`)
}
