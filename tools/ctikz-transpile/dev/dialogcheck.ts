// usage: [PART=i/n] [ONLY=regex] [KEYS=regex] [OPTS=1] [TOP=n] [OUT_DIR=dir] node dev/dialogcheck.ts
// Parts that run side by side (PART=0/20 …) need a folder of their own for LaTeX: OUT_DIR.
// Every value of every key of the Global defaults dialog (dialogsettings.json, read
// from the real dialog once: add new ones by hand; numbers up to the dialog's limits) on every component of the library, without sampling, against LaTeX.
// OPTS=1: also with each option of the component switched on (e.g. `bodydiode` and `diodes/scale`).
// Reports: the drawing under the setting, whether LaTeX, the app and keepLook agree on which
// components change.
import { readFileSync } from "node:fs"
import * as generated from "../../../src/generated/ctikz/components.ts"
import { LIBRARY } from "../../../src/generated/ctikz/library.ts"
import { TEXTS } from "../../../src/generated/ctikz/texts.ts"
import { OPTIONS } from "../../../src/generated/ctikz/options.ts"
import { pinsOf } from "../../../src/scripts/ctikz/library.ts"
import { keepLook } from "../../../src/scripts/ctikz/keepLook.ts"
import { documentOptions, prepareNode, preparePathSymbol, preparePole } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { isKnownDefault, tikzOption } from "../../../src/scripts/ctikz/optionSwitches.ts"
import { Runtime, type Op } from "../../../src/scripts/ctikz/runtime.ts"
import { parseOption, type OptionValue } from "../../../src/scripts/save/legacyOptions.ts"
import { OUTER } from "../src/ir.ts"
import { compare, runGenerated, runOracle, unordered, type Case } from "../src/oracle.ts"

const only = process.env.ONLY ? new RegExp(process.env.ONLY) : /./
const onlyKeys = process.env.KEYS ? new RegExp(process.env.KEYS) : /./
const [part, parts] = (process.env.PART ?? "0/1").split("/").map(Number)
const fns = generated as unknown as Record<string, any>
const CM = 72.27 / 2.54
const POLES = ["ocirc", "circ"]
type Setting = { key: string; values: OptionValue[] }
const dialog = (JSON.parse(readFileSync(new URL("dialogsettings.json", import.meta.url), "utf8")) as Setting[]).filter(
	(s) => onlyKeys.test(s.key)
)
const settings = dialog.flatMap((s) => s.values.map((value) => ({ key: s.key, value })))

const RESET = Object.entries(OPTIONS.handlers)
	.filter(([key, handler]) => handler.shapes && key.endsWith("/default"))
	.map(([key]) => `\\pgfkeys{${key}}`)
	.join("")

function drawNode(id: string, options: string[]) {
	const node = prepareNode(id, options, null, { rotation: 0, scaleX: 1, scaleY: 1 })
	if (!node) return "not drawn"
	const params = {
		...(node.params as Case["params"]),
		...Object.fromEntries(OUTER.map((k, j) => [k, [1, 0, 0, 1][j]])),
	}
	return {
		ops: runGenerated(fns[`${node.id}_draw`], params),
		anchor: (name: string) => node.anchor(() => undefined, name),
	}
}
const END: [number, number] = [3 * CM, 1 * CM]
// as in the app, which passes the global convention with the placement (bipoleComponent.ts)
let convention = "noold"
function drawPath(id: string, options: string[]): Op[] | string {
	const direction = (Math.atan2(1, 3) * 180) / Math.PI
	const symbol = preparePathSymbol(id, options, null, {
		direction,
		mirror: false,
		invert: false,
		scale: 1,
		voltageConvention: convention,
	})
	if (!symbol) return "not drawn"
	const [c, s] = [Math.cos((direction * Math.PI) / 180), Math.sin((direction * Math.PI) / 180)]
	const outer = [c, s, -s, c]
	const mid: [number, number] = [END[0] / 2, END[1] / 2]
	const place = (ops: Op[], [x, y]: [number, number]) => {
		for (const o of ops) {
			const points = "p" in o ? o.p : []
			for (let i = 0; i < points.length; i += 2) {
				points[i] += x
				points[i + 1] += y
			}
			if (o.op === "text") {
				o.m[4] += x
				o.m[5] += y
			}
			if (o.op === "use")
				for (const k of ["stroke", "fill"] as const)
					if ([".", "initial", "document"].includes(o[k])) o[k] = "black"
			if (o.op === "text" && [".", "initial", "document"].includes(o.fill)) o.fill = "black"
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
	rt.lineto(...END)
	rt.usePath("stroke")
	const poles = POLES.flatMap((pole, i) => {
		const p = preparePole(pole, null, 1, "")
		return p ? place(runGenerated(fns[`${p.id}_draw`], p.params as Case["params"]), i ? END : [0, 0]) : []
	})
	return [...place(body, mid), ...poles, ...rt.ops]
}
const traced = (ops: Op[]) => ops.filter((o, i) => !(o.op === "M" && ops[i + 1]?.op === "M" && i > ops.length - 9))
const noText = (ops: Op[]) => ops.filter((o) => o.op !== "text")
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

const rounded = (ops: Op[]) =>
	JSON.stringify(ops, (_, v) => (typeof v === "number" ? Math.round(v * 200) / 200 + 0 : v))
const ctikzValue = (v: OptionValue) => (typeof v === "string" && v.includes(",") ? `{${v}}` : v)
type Item = { component: (typeof LIBRARY)[number]; own?: string; setting?: (typeof settings)[number]; base: number }
const items: Item[] = []
LIBRARY.forEach((component, i) => {
	if (i % parts !== part || !only.test(component.id)) return
	const owns: (string | undefined)[] = [undefined]
	if (process.env.OPTS) {
		owns.pop()
		owns.push(...[...component.options, ...component.choices.flatMap((c) => c.options)].map((o) => o.name))
	}
	for (const own of owns) {
		const base = items.length
		items.push({ component, own, base })
		for (const setting of settings) items.push({ component, own, setting, base })
	}
})
const ownOption = (it: Item) => (it.own ? tikzOption(...parseOption(it.own), it.component.type === "node") : "")
const MARK =
	'\\mathcode`\\-="8000 \\begingroup\\lccode`\\~=`\\-\\lowercase{\\endgroup\\def~{\\mathchar"2200 \\kern0.01pt }}'
const cases: Case[] = items.map((it) => {
	const { component: c, setting } = it
	const own = ownOption(it)
	const draw =
		c.type === "node" ?
			`\\node[${[c.id, own].filter(Boolean).join(", ")}] (n) at (0,0) {};`
		:	`\\draw (0,0) to[${[c.id, own, `bipole nodes={${POLES[0]}}{${POLES[1]}}`].filter(Boolean).join(", ")}] (3,1);`
	// written as the export does
	const set = setting ? `\\ctikzset{${tikzOption(setting.key, setting.value, false)}}` : ""
	return {
		shape: "",
		params: {},
		anchors: c.type === "node" ? ["north east", "west", ...pinsOf(c, it.own ? [it.own] : [])] : [],
		code: `${MARK}\\ctikzset{${documentOptions.package}}${RESET}${set}${draw}`,
	}
})
const traces = Array.from({ length: Math.ceil(cases.length / 1500) }, (_, i) =>
	runOracle(cases.slice(i * 1500, (i + 1) * 1500))
).flat()
const drawApp = (it: Item) => {
	documentOptions.defaults = it.setting ? tikzOption(it.setting.key, it.setting.value, false) : ""
	convention = it.setting?.key === "voltage dir" ? String(it.setting.value) : "noold"
	try {
		const own = ownOption(it)
		if (it.component.type === "node") return drawNode(it.component.id, own ? [own] : [])
		const ops = drawPath(it.component.id, own ? [own] : [])
		return typeof ops === "string" ? ops : { ops, anchor: undefined }
	} finally {
		documentOptions.defaults = ""
	}
}
const fails = new Map<string, string[]>()
const fail = (k: string, x: string) => fails.set(k, [...(fails.get(k) ?? []), x])
const count = { pairs: 0, ok: 0, changed: 0, unchanged: 0, invalid: 0, texts: 0 }
let baseApp: ReturnType<typeof drawApp>
items.forEach((it, i) => {
	const trace = traces[i]
	const app = drawApp(it)
	if (!it.setting) baseApp = app
	const label = `${it.component.id}${it.own ? ` [${it.own}]` : ""} + ${it.setting ? `${it.setting.key}=${it.setting.value}` : "(nothing)"}`
	if (it.setting) count.pairs++
	if (trace.error || typeof app === "string" || typeof baseApp === "string") {
		count.invalid++
		fail(`LaTeX: ${trace.error ?? "fine"} / app: ${typeof app === "string" ? app : "drawn"}`, label)
		return
	}
	let diff: string | undefined
	const want = it.component.type === "path" ? traced(trace.ops) : trace.ops
	diff = compare(want, app.ops)
	if (diff && !compare(unordered(noText(want)), unordered(noText(app.ops)), 0.02)) {
		const [a, b] = [want.filter((o) => o.op === "text"), app.ops.filter((o) => o.op === "text")]
		diff = compare(a.map((o) => ({ ...o, clip: [] })) as Op[], b.map((o) => ({ ...o, clip: [] })) as Op[], 0.02)
	}
	// + and - have the same size: the minus of LaTeX is 0.01pt wider here
	const [signs, mine] = [
		trace.ops.filter((o) => o.op === "text") as any[],
		app.ops.filter((o) => o.op === "text" && o.text.trim()) as any[],
	]
	if (signs.length === mine.length)
		signs.forEach((x, k) => {
			const size = TEXTS[mine[k].text]
			if (size && Math.abs(x.size.w - size.w - 0.01 * (mine[k].text.match(/-/g) ?? []).length) > 0.004)
				diff ??= `text ${mine[k].text}: width ${x.size.w}`
			if (size) count.texts++
		})
	// `compare` doesn't notice NaN
	if (app.ops.some((o) => "p" in o && o.p.some((v) => !Number.isFinite(v)))) diff ??= "NaN in the app's drawing"
	for (const [name, at] of trace.anchors) {
		try {
			const p = app.anchor!(name)
			if (Math.hypot(p.x - at.x, p.y - at.y) > 0.015) diff ??= `anchor ${name}: ${at.x},${at.y} vs ${p.x},${p.y}`
		} catch {
			diff ??= `no anchor ${name}`
		}
	}
	if (diff) fail(`differs: ${it.setting?.key} ${diff.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, "#")}`, `${label}: ${diff}`)
	else if (it.setting) count.ok++
	if (!it.setting) return
	const base = traces[it.base]
	const anchorsMoved = [...trace.anchors].some(([n, p]) => {
		const q = base.anchors.get(n)!
		return Math.hypot(p.x - q.x, p.y - q.y) > 0.005
	})
	const latexChanged = !!compare(base.ops, asDrawn(trace.ops), 0.005) || anchorsMoved
	count[latexChanged ? "changed" : "unchanged"]++
	// a constant, so that TypeScript still knows in the function below that it is no error text
	const before = baseApp
	const appChanged =
		rounded(before.ops) !== rounded(app.ops) ||
		[...trace.anchors.keys()].some((n) => {
			try {
				const [p, q] = [before.anchor!(n), app.anchor!(n)]
				return Math.hypot(p.x - q.x, p.y - q.y) > 0.005
			} catch {
				return false
			}
		})
	if (latexChanged !== appChanged)
		fail(`changes in ${latexChanged ? "LaTeX only" : "the app only"}: ${it.setting.key}`, label)
	// keepLook
	const options = it.own ? Object.fromEntries([parseOption(it.own)]) : {}
	const saved = {
		type: it.component.type,
		id: it.component.id,
		options,
		...(it.component.type === "path" ? { poles: { start: POLES[0], end: POLES[1] } } : {}),
	}
	const kept = keepLook([saved], { [it.setting.key]: it.setting.value }, {}).components[0] as { options?: object }
	const isKept = JSON.stringify(kept.options ?? {}) !== JSON.stringify(options)
	const isOwn = it.setting.key in options
	if (latexChanged && !isKept && !isOwn) fail(`keepLook misses ${it.setting.key}`, label)
})
console.log(JSON.stringify({ part, ...count }))
for (const [k, l] of [...fails].sort((a, b) => b[1].length - a[1].length)) {
	console.log(`${l.length} × ${k}`)
	for (const x of l.slice(0, Number(process.env.TOP ?? 3))) console.log(`    ${x}`)
}
