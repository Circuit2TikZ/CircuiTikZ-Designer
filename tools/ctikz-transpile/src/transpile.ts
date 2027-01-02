import { writeFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { DIRECTION, input, MACRO_PARAMS, op, OUTER, type Stmt } from "./ir.ts"
import { ctikzVersion, load } from "./load.ts"
import { UNIT_PT } from "../../../src/scripts/ctikz/optstore.ts"
import { ANGLE, generate, schema, type ComponentCode } from "./codegen.ts"
import type { Pgf } from "./pgf/pgf.ts"
import { TexError, type Engine } from "./tex/engine.ts"
import { cs, strToks, toksToString, type Tok } from "./tex/tokens.ts"

// The transpiler: loads CircuiTikZ, then executes each shape with its numeric options as
// symbolic inputs and generates TypeScript for the drawing and the anchors.

export interface ComponentSpec {
	/** shape name as declared by \pgfdeclareshape */
	shape: string
	/** pgfkeys below /tikz/circuitikz that become parameters; "all": every numeric or length key */
	keys: string[] | "all"
	/** settings before the shape is drawn (\ctikzset list), e.g. for resistor styles */
	setup?: string
}

/** Lengths that are not keys: the bipole length and the TikZ line width (in pt). */
const RLEN = "bipoles/length"
const LINE_WIDTH = "lineWidth"
/** Options with LaTeX code that is typeset */
export const TEXT_KEYS =
	/(^amplifiers\/(plus|minus)|\/inner (plus|minus)|\/(border |inner |outer )?(label )?font(2|ud)?|^european ports font|\/text( in| out)?|\/flipflop\/t[1-6ud])$/

/** Values with a number that are keys of TikZ itself, not below /tikz/circuitikz: the inputs of the logic gates */
export const TIKZ_NUMBERS = ["number inputs", "inner inputs"]

const TWO_BJT_PINS = "tripoles/bjt/emitters=2, tripoles/bjt/collectors=2"
/** Options for shapes that have none or only one of their numbered pins at the defaults: two show how the anchors differ */
const ALL_PINS: Record<string, string> = {
	muxdemux: "multipoles/muxdemux/NR=2, multipoles/muxdemux/NT=2",
	bjtnpn: TWO_BJT_PINS,
	bjtpnp: TWO_BJT_PINS,
}

export const SPIKE: ComponentSpec[] = [
	{
		shape: "resistorshape",
		keys: [
			"bipoles/resistor/width",
			"bipoles/resistor/height",
			"resistors/zigs",
			"resistors/zigzag stub",
			"resistors/scale",
			"bipoles/thickness",
		],
	},
	{
		shape: "genericshape",
		keys: ["bipoles/generic/width", "bipoles/generic/height", "resistors/scale", "bipoles/thickness"],
	},
	{
		shape: "cuteinductorshape",
		keys: [
			"bipoles/cuteinductor/width",
			"bipoles/cuteinductor/height",
			"bipoles/cuteinductor/lower coil height",
			"bipoles/cuteinductor/coils",
			"bipoles/cuteinductor/coil aspect",
			"inductors/scale",
			"bipoles/thickness",
		],
	},
]

/** How the oracle switches a boolean option: \pgfkeys lists for true and false. */
export interface FlagKeys {
	on: string
	off: string
	/** the \newif flag without `if` (the oracle sets it directly: a key may switch others too) */
	flag?: string
}

const POLES = ["circ", "ocirc", "diamondpole", "odiamondpole", "squarepole", "osquarepole"]

/** per engine: the plain values that key code assigns with `\ctikzset{key=value}` */
const assignedValues = new WeakMap<Engine, Map<string, Set<string>>>()
function valuesSetByKeys(e: Engine): Map<string, Set<string>> {
	let out = assignedValues.get(e)
	if (out) return out
	out = new Map()
	assignedValues.set(e, out)
	for (const [n, m] of e.st.meanings) {
		if (!n.startsWith("pgfk@") || !n.endsWith("/.@cmd") || m.t !== "macro") continue
		for (const [, list] of toksToString(m.body).matchAll(/\\ctikzset\s*\{([^{}]*)\}/g))
			for (const item of list.split(",")) {
				const kv = /^\s*([^=#\\]+?)\s*=\s*([A-Za-z][\w ]*?)\s*$/.exec(item)
				if (kv) out.set(kv[1], (out.get(kv[1]) ?? new Set()).add(kv[2]))
			}
	}
	return out
}

/**
 * Values of a choice option: the subkeys of a `.is choice` key, the poles for `…/shape`, or the
 * values other keys set (`european not symbol=ieee circle` sets `european not shape=notcirc`).
 */
function choiceDomain(e: Engine, key: string, def: string): string[] | undefined {
	const prefix = `pgfk@/tikz/circuitikz/${key}/`
	const sub = [...e.st.meanings.keys()]
		.filter((n) => n.startsWith(prefix) && n.endsWith("/.@cmd"))
		.map((n) => n.slice(prefix.length, -"/.@cmd".length))
		// (not the empty name: `inductor//.@cmd` is the code of `inductor=` with nothing)
		.filter((v) => v && !v.includes("/"))
	const set = valuesSetByKeys(e).get(key)
	const dom =
		sub.length ? sub
		: key.endsWith("/shape") ? POLES
		: set ? [...set]
		: undefined
	return dom && [def, ...dom.filter((v) => v !== def)]
}

/**
 * \newif flags that keys switch become boolean parameters: `.is if` keys (named by the key) and
 * flags set by key code such as `twolineschoke` (named by the key that sets them true).
 */
function freeFlags(
	e: Engine,
	params: Record<string, number | string | boolean>,
	flagKeys: Record<string, FlagKeys>,
	fixed: Set<string>
) {
	const short = (path: string) => path.replace(/^\/tikz\/circuitikz\//, "")
	// a flag switched by a TikZ key (`/tikz/photo`) is named like its \ctikzset twin (`photo`)
	const name0 = (path: string) => path.replace(/^\/tikz\/(circuitikz\/)?/, "")
	const on = new Map<string, string[]>(),
		off = new Map<string, string[]>()
	for (const [n, m] of e.st.meanings) {
		if (!n.startsWith("pgfk@") || !n.endsWith("/.@cmd") || m.t !== "macro") continue
		const key = n.slice(5, -6)
		const body = m.body
		for (let i = 0; i < body.length; i++) {
			const t = body[i]
			if (t.k !== "cs") continue
			if (t.name === "ctz@pgfkeys@if") {
				// .is if: the flag name follows in braces
				const name = toksToString(
					body.slice(
						i + 2,
						body.findIndex((x, j) => j > i + 1 && x.k === "ch" && x.cat === 2)
					)
				)
				const flag = `if${name}`
				if (!e.flagParams.has(flag)) {
					e.flagParams.set(flag, short(key))
					flagKeys[short(key)] = { on: `${key}=true`, off: `${key}=false`, flag: name }
				}
				continue
			}
			const mm = /^(.*)(true|false)$/.exec(t.name)
			const fm = mm && e.meaning(`if${mm[1]}`)
			if (!fm || fm.t !== "prim" || (fm.name !== "iftrue" && fm.name !== "iffalse")) continue
			const map = mm![2] === "true" ? on : off
			map.set(`if${mm![1]}`, [...(map.get(`if${mm![1]}`) ?? []), key])
		}
	}
	// the shortest keys (usually the plain switches like `twolineschoke`)
	const pick = (k: string[] | undefined) => k?.sort((a, b) => a.length - b.length)[0]
	for (const flag of new Set([...on.keys(), ...off.keys()])) {
		if (e.flagParams.has(flag)) continue
		const [onKey, offKey] = [pick(on.get(flag)), pick(off.get(flag))]
		const m = e.meaning(flag)
		const def = m?.t === "prim" && m.name === "iftrue"
		// a flag that keys only switch one way (`photo`) is an option if that way is not the default
		if (!onKey && !def) continue
		if (!offKey && def) continue
		// named by the key that switches it on; a flag that only a key like `nobase` switches off is
		// named by itself (true still means on). Two flags of one key stay separate.
		let name = onKey ? name0(onKey) : flag.slice(2)
		// nor may it take the name of a value option (`color` is both: `color=red` and its flag)
		const valueKey = name === "color" || e.isDefined(`pgfk@/tikz/circuitikz/${name}`)
		if (valueKey || [...e.flagParams.values()].includes(name)) name = `${name}:${flag.slice(2)}`
		e.flagParams.set(flag, name)
		// one key that switches by its value, like `color=<color>` / `color=none`
		flagKeys[name] = {
			...(onKey === offKey ?
				{ on: `${onKey}=red`, off: `${onKey}=none` }
			:	{ on: onKey ?? "", off: offKey ?? "" }),
			flag: flag.slice(2),
		}
	}
	for (const [flag, name] of e.flagParams) {
		// a fixed flag keeps its meaning (true or false), as the default
		if (fixed.has(name)) {
			e.flagParams.delete(flag)
			delete flagKeys[name]
			continue
		}
		const m = e.meaning(flag)
		params[name] = m?.t === "prim" && m.name === "iftrue"
		e.setMeaning(flag, { t: "prim", name: "ctz@ifsym" }, true)
	}
}

function usedInputs(lists: Stmt[][]): Set<string> {
	const out = new Set<string>()
	const val = (v: unknown): void => {
		if (typeof v !== "object" || v === null) return
		const x = v as { k: string; name?: string; a?: unknown[] }
		if (x.k === "in") out.add(x.name!)
		else if (x.k === "op") x.a!.forEach(val)
	}
	const walk = (list: Stmt[]): void => {
		for (const s of list) {
			if (s.k === "call") s.args.forEach(val)
			else if (s.k === "let" || s.k === "set") val(s.v)
			else if (s.k === "if") {
				val(s.c)
				walk(s.t)
				walk(s.f)
			} else if (s.k === "loop") walk(s.body)
		}
	}
	lists.forEach(walk)
	return out
}

/** "file:12" and "file:30" as "file:12–30" (one line: "file:12") */
function sourceRange(from?: string, to?: string): string | undefined {
	if (!from) return undefined
	const [f, a] = from.split(":")
	const [g, b] = (to ?? from).split(":")
	return f !== g || a === b ? from : `${f}:${a}–${b}`
}

export interface FreeParams {
	params: Record<string, number | string | boolean>
	lengthKeys: string[]
	flagKeys: Record<string, FlagKeys>
}

/**
 * Make options symbolic inputs in the engine's current state: the given numeric keys, or with
 * "all" every number, length, string and flag option. Returns their defaults.
 */
export function freeParams(e: Engine, pgf: Pgf, keys: ComponentSpec["keys"], fixed = new Set<string>()): FreeParams {
	const reg = (name: string) => {
		const m = e.meaning(name)
		if (!m || m.t !== "reg") throw new TexError(`no register \\${name}`)
		return m.idx
	}
	e.flagParams.clear()
	e.domains.clear()
	const params: Record<string, number | string | boolean> = {}
	const lengthKeys: string[] = []
	const flagKeys: Record<string, FlagKeys> = {}
	if (keys === "all") {
		freeFlags(e, params, flagKeys, fixed)
		// the linear part of the transformation that the node is drawn in (see Pgf.outer)
		if (!fixed.has(OUTER[0])) {
			OUTER.forEach((k, i) => (params[k] = i === 0 || i === 3 ? 1 : 0))
			pgf.outer = OUTER.map((k) => input(k)) as typeof pgf.outer
		} else pgf.outer = [1, 0, 0, 1]
		params[DIRECTION] = 0
		e.defMacro("pgf@circ@direction", [{ k: "sym", v: input(DIRECTION) }, ...strToks(".0")], true)
		// the color that `color=<color>` stores (the key has no initial value)
		if (!e.isDefined("pgfk@/tikz/circuitikz/color"))
			e.defMacro("pgfk@/tikz/circuitikz/color", strToks("black"), true)
		// every key whose value is a number or a length (lengths are parameters in pt)
		const PREFIX = "pgfk@/tikz/circuitikz/"
		for (const [name, m] of e.st.meanings) {
			if (!name.startsWith(PREFIX) || name.includes("/.@") || m.t !== "macro" || m.params.length) continue
			const key = name.slice(PREFIX.length)
			if (fixed.has(key)) continue
			const text = toksToString(m.body).trim()
			// digits with a leading zero (`00`, `0110000`) are a string the shape splits, not a number
			if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(text) && !/^0\d/.test(text)) {
				params[key] = Number(text)
				e.defMacro(name, [{ k: "sym", v: input(key) }], true)
				continue
			}
			const d = /^([-+]?(?:\d+\.?\d*|\.\d+))\s*(pt|cm|mm|in|bp|em|ex)$/.exec(text)
			if (d) {
				params[key] = Number(d[1]) * UNIT_PT[d[2]]
				lengthKeys.push(key)
				e.defMacro(name, [{ k: "sym", v: input(key) }, ...strToks("pt")], true)
				continue
			}
			// LaTeX code to typeset, and the font commands before it
			if (TEXT_KEYS.test(key)) {
				// expanded: the parameter holds `\\tiny`, not CircuiTikZ's macro for it
				params[key] = toksToString(e.expandFully(m.body))
				e.defMacro(name, [{ k: "sym", v: input(key) }], true)
				continue
			}
			// other plain text values are string (choice) options
			if (text && !text.includes("$") && m.body.every((t) => t.k === "ch")) {
				params[key] = text
				e.defMacro(name, [{ k: "sym", v: input(key) }], true)
				const dom = choiceDomain(e, key, text)
				if (dom) e.domains.set(key, dom)
			}
		}
		for (const [macro, { name, values }] of Object.entries(MACRO_PARAMS)) {
			const m = e.meaning(macro)
			if (fixed.has(name) || m?.t !== "macro") continue
			params[name] = toksToString(m.body).trim()
			e.defMacro(macro, [{ k: "sym", v: input(name) }], true)
			e.domains.set(name, values)
		}
		for (const key of TIKZ_NUMBERS) {
			const name = `pgfk@/tikz/${key}`
			const m = e.meaning(name)
			if (fixed.has(key) || m?.t !== "macro") continue
			params[key] = Number(toksToString(m.body).trim())
			e.defMacro(name, [{ k: "sym", v: input(key) }], true)
		}
	} else
		for (const key of keys) {
			const m = e.meaning(`pgfk@/tikz/circuitikz/${key}`)
			if (!m || m.t !== "macro") throw new TexError(`no key ${key}`)
			const def = Number(toksToString(m.body).trim())
			if (!Number.isFinite(def)) throw new TexError(`key ${key} is not numeric: ${toksToString(m.body)}`)
			params[key] = def
			e.defMacro(`pgfk@/tikz/circuitikz/${key}`, [{ k: "sym", v: input(key) }], true)
		}
	params[RLEN] = e.getReg("dimen", reg("pgf@circ@Rlen")) as number
	e.setReg("dimen", reg("pgf@circ@Rlen"), input(RLEN), true)
	e.setReg("dimen", reg("pgf@circ@scaled@Rlen"), input(RLEN), true)
	params[LINE_WIDTH] = 0.4
	e.setReg("dimen", reg("pgflinewidth"), input(LINE_WIDTH), true)
	return { params, lengthKeys, flagKeys }
}

export function transpile(specs: ComponentSpec[]): { code: string; components: ComponentCode[]; stats: string[] } {
	const { e, pgf, shapes } = load()
	if (process.env.JOINS) e.joinAborts = new Map()
	const stats: string[] = []
	const base = e.snapshot()
	const components: ComponentCode[] = []
	for (const spec of specs) {
		e.restore(base)
		const t0 = performance.now()
		// options that the shape needs at build time (a string it splits, a choice without a
		// domain): transpile again with them fixed at their defaults
		const fixed = new Set<string>()
		const why = new Map<string, string>()
		// the search for an option behind another TeX error: the error, the option tried for it
		let trial: { msg: string; key: string; tried: Set<string> } | undefined
		for (;;)
			try {
				components.push(one(spec, fixed, why, t0))
				break
			} catch (err) {
				// JOINS=1: why conditionals could not be joined (when a shape has too many paths)
				if (process.env.JOINS && e.joinAborts)
					console.log([...e.joinAborts].sort((a, b) => b[1] - a[1]).slice(0, 12))
				const msg = (err as Error).message
				let ks: string[]
				if (msg.includes("must be known at build time")) {
					// the option itself, or the options a variable that must be known depends on
					ks = [...msg.matchAll(/p\["([^"]+)"\]/g)].map((m) => m[1]).filter((k) => !fixed.has(k))
				} else {
					// another TeX error on a path that decided on options: that combination fails in TeX
					// too (muxdemux without `straight numbers` gives `\ifnum0.0=2`). Fix one option of the
					// path, the last decided first; if the error stays, try the next one instead.
					if (trial && trial.msg === msg) {
						fixed.delete(trial.key)
						why.delete(trial.key)
					} else trial = { msg, key: "", tried: new Set() }
					const t = trial
					const next =
						err instanceof TexError ?
							(err.pathOptions ?? []).find((k) => !fixed.has(k) && !t.tried.has(k))
						:	undefined
					ks = next && t.tried.size < 8 ? [next] : []
					if (next) {
						t.key = next
						t.tried.add(next)
					}
				}
				if (process.env.JOINS) console.log(`fixing ${ks.join(", ")}: ${msg.slice(0, 120)}`)
				if (!ks.length || spec.keys !== "all" || fixed.size >= 24) throw err
				for (const k of ks) {
					fixed.add(k)
					why.set(k, msg.includes("must be known at build time") ? "build time" : msg.slice(0, 80))
				}
				e.restore(base)
			}
	}
	return { code: generate(components, ctikzVersion()), components, stats }

	function one(spec: ComponentSpec, fixed: Set<string>, why: Map<string, string>, t0: number): ComponentCode {
		const set = (options: string) =>
			e.execToks([cs("ctikzset"), { k: "ch", c: "{", cat: 1 }, ...strToks(options), { k: "ch", c: "}", cat: 2 }])
		// the anchors a node defines when it is created (chip pins, gate inputs), at the defaults
		const defaults = e.snapshot()
		if (ALL_PINS[spec.shape]) set(ALL_PINS[spec.shape])
		const nodeAnchors = shapes.anchorFamilies(shapes.get(spec.shape))
		e.restore(defaults)
		const { params, lengthKeys, flagKeys } = freeParams(e, pgf, spec.keys, fixed)
		if (spec.setup) set(spec.setup)
		const shape = shapes.get(spec.shape)
		const logStart = e.log.length
		const after = e.snapshot()
		// TikZ puts the node's center anchor at the node position (anchor=center)
		// an invalid combination of options ends its path with rt.fail (Engine.inputError)
		e.errorPaths = true
		let draw: Stmt[]
		try {
			draw = e.explore(() => shapes.drawNode(shape))
		} finally {
			e.errorPaths = false
		}
		const anchors = new Map<string, Stmt[]>()
		for (const name of shape.anchors.keys()) {
			e.restore(after)
			anchors.set(
				name,
				e.explore(() => {
					const c = shapes.anchor(shape, "center")
					const p = shapes.anchor(shape, name)
					e.emit({ k: "call", fn: "setResult", args: [op("-", p.x, c.x), op("-", p.y, c.y)] })
				})
			)
		}
		const at = (code: Tok[]) => {
			e.restore(after)
			return e.explore(() => {
				const c = shapes.anchor(shape, "center")
				const p = shapes.anchorAt(shape, code)
				e.emit({ k: "call", fn: "setResult", args: [op("-", p.x, c.x), op("-", p.y, c.y)] })
			})
		}
		// a family's code with a symbolic number; if it needs the number at build time (a name built
		// from it), its members at the defaults are anchors of their own
		const families: NonNullable<ComponentCode["families"]> = []
		const single = new Map(nodeAnchors.single)
		for (const f of nodeAnchors.families)
			try {
				e.errorPaths = true
				families.push({ prefix: f.prefix, stmts: at(f.code), members: [...f.members.keys()] })
			} catch (err) {
				if (!(err instanceof TexError)) throw err
				e.log.push(`${spec.shape}: anchors ${f.prefix}<n> one by one (${err.message.slice(0, 80)})`)
				for (const [name, code] of f.members) single.set(name, code)
			} finally {
				e.errorPaths = false
			}
		// they exist for some option values only (`rpin 1` needs a right pin): errors end the path
		e.errorPaths = true
		try {
			for (const [name, code] of single) anchors.set(name, at(code))
		} finally {
			e.errorPaths = false
		}
		// the border at a direction, as for an angle anchor (\pgfqpointpolar{angle}{1pt}), centered
		let border: Stmt[] | undefined
		if (shape.border) {
			e.restore(after)
			border = e.explore(() => {
				const c = shapes.anchor(shape, "center")
				const a = input(ANGLE)
				const b = shapes.border(shape, { x: op("cos", a), y: op("sin", a) })
				e.emit({ k: "call", fn: "setResult", args: [op("-", b.x, c.x), op("-", b.y, c.y)] })
			})
		}
		// only the parameters the shape reads
		const used = usedInputs([
			draw,
			...anchors.values(),
			...families.map((f) => f.stmts),
			...(border ? [border] : []),
		])
		if (OUTER.some((k) => used.has(k))) for (const k of OUTER) used.add(k)
		for (const k of Object.keys(params)) if (!used.has(k)) delete params[k]
		const c: ComponentCode = {
			name: spec.shape,
			params,
			lengthKeys: lengthKeys.filter((k) => used.has(k)),
			flagKeys: Object.fromEntries(Object.entries(flagKeys).filter(([k]) => used.has(k))),
			domains: Object.fromEntries([...e.domains].filter(([k]) => used.has(k))),
			draw,
			anchors,
			border,
			families: families.length ? families : undefined,
			source: sourceRange(shape.from, shape.to),
			fixed: fixed.size ? [...fixed] : undefined,
			fixedWhy: fixed.size ? Object.fromEntries(why) : undefined,
			notes: [...new Set(e.log.slice(logStart))],
		}
		stats.push(`${spec.shape}: ${(performance.now() - t0).toFixed(0)} ms, ${anchors.size} anchors`)
		return c
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const here = dirname(fileURLToPath(import.meta.url))
	const outDir = join(here, "../out")
	mkdirSync(outDir, { recursive: true })
	const { code, components, stats } = transpile(SPIKE)
	writeFileSync(join(outDir, "components.ts"), code)
	writeFileSync(
		join(outDir, "components.schema.json"),
		JSON.stringify(schema(components, ctikzVersion()), null, "\t")
	)
	console.log(stats.join("\n"))
	console.log(`generated ${code.length} bytes, ${code.split("\n").length} lines`)
}
