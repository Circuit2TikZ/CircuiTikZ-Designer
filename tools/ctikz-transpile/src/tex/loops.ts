import { isNum, op, variable, type V } from "../ir.ts"
import { splitTop, trim } from "../pgf/pgfkeys.ts"
import { pgfmathParse } from "../pgf/pgfmath.ts"
import { formatNum, macroNumber, NeedSymbolic, TexError, UnrollAbort, type Ctx, type Engine } from "./engine.ts"
import { cs, isSpace, strToks, toksToString, type MarkTok, type Tok } from "./tokens.ts"

// Loops (\pgfmathloop, plain \loop and \foreach). A loop is first unrolled concretely. If a
// condition inside depends on an option, the loop is summarized instead: registers that change
// in an iteration become variables of the generated code, and one iteration is executed
// symbolically as the body of a `while (true)` loop that ends in `continue` or `break`.
// Unless the condition is nested in the body (a pin option of a flipflop, where the key names
// come from the counter): then the loop is unrolled with the body's conditionals forking and
// joining as elsewhere, as long as the loop's own test stays concrete.

const MAX_ITERATIONS = 10000

interface LoopSpec {
	/** run one iteration; returns whether the loop continues */
	iteration: (symbolic: boolean) => boolean
	/** prepare symbolic execution (loop counters as variables) */
	setupSymbolic?: () => void
	label: string
}

/** Runs an iteration that ends at the mark: a join around the loop may run it, one inside the iteration may not */
function untilMark(e: Engine, end: MarkTok, run: () => void): void {
	e.ownMarks.add(end)
	try {
		run()
	} finally {
		e.ownMarks.delete(end)
	}
}

function mark(label: string, run: () => void): MarkTok {
	return { k: "mark", label, run }
}

export function runLoop(e: Engine, spec: LoopSpec): void {
	const snap = e.snapshot()
	const depth = e.st.cond.length
	const probe: Ctx = { kind: "probe", stmts: e.stmts }
	e.ctxStack.push(probe)
	try {
		for (let n = 0; ; n++) {
			if (n > MAX_ITERATIONS) throw new TexError(`${spec.label}: more than ${MAX_ITERATIONS} iterations`)
			if (!spec.iteration(false)) break
		}
		e.ctxStack.pop()
		return
	} catch (x) {
		e.ctxStack.pop()
		if (!(x instanceof NeedSymbolic) || x.ctx !== probe) throw x
		e.restore(snap)
		if (x.depth > depth && unroll(e, spec, depth, snap)) return
		// the options of the condition: fixing them unrolls the loop (see Engine.concretize)
		e.loopDeps.push([...e.inputsOf(x.cond)])
		try {
			summarize(e, spec)
		} finally {
			e.loopDeps.pop()
		}
	}
}

/** Unroll in the current exploration; false (state restored) if the loop's test became symbolic. */
function unroll(e: Engine, spec: LoopSpec, depth: number, snap: ReturnType<Engine["snapshot"]>): boolean {
	e.unrollDepths.push(depth)
	try {
		for (let n = 0; ; n++) {
			if (n > MAX_ITERATIONS) throw new TexError(`${spec.label}: more than ${MAX_ITERATIONS} iterations`)
			if (!spec.iteration(false)) return true
		}
	} catch (x) {
		if (!(x instanceof UnrollAbort)) throw x
		e.restore(snap)
		return false
	} finally {
		e.unrollDepths.pop()
	}
}

export function summarize(e: Engine, spec: LoopSpec): void {
	spec.setupSymbolic?.()
	// discovery: which registers does an iteration change?
	const base = e.snapshot()
	const changed = new Set<string>()
	e.explore(
		() => {
			spec.iteration(true)
		},
		() => {
			for (const kind of ["count", "dimen"] as const) {
				const before = kind === "count" ? base.state.counts : base.state.dimens
				const after = kind === "count" ? e.st.counts : e.st.dimens
				for (const [idx, v] of after) if (before.get(idx) !== v) changed.add(`${kind}:${idx}`)
			}
			// macros that hold a number and change (`\pgfmathsetmacro{\currenta}{\currenta+\stepa}`)
			for (const k of e.st.meanings.changedKeys(base.state.meanings)) {
				const was = base.state.meanings.get(k)
				if (was === e.st.meanings.get(k) || macroNumber(was, true) === undefined) continue
				if (macroNumber(e.st.meanings.get(k), true) !== undefined) changed.add(`macro:${k}`)
			}
		}
	)
	e.restore(base)
	// the changed registers become variables
	for (const key of changed) {
		if (key.startsWith("macro:")) {
			const name = key.slice("macro:".length)
			const v = e.newVar("m")
			const m = e.meaning(name)!
			e.emit({ k: "let", name: v, v: macroNumber(m, true)! })
			e.st.meanings.set(name, {
				...(m as Extract<typeof m, { t: "macro" }>),
				body: [{ k: "sym", v: variable(v) }],
			})
			e.st.loopVars.set(key, v)
			continue
		}
		const [kind, idxs] = key.split(":") as ["count" | "dimen", string]
		const idx = Number(idxs)
		const name = e.newVar(kind === "count" ? "n" : "d")
		e.emit({ k: "let", name, v: e.getReg(kind, idx) })
		;(kind === "count" ? e.st.counts : e.st.dimens).set(idx, variable(name))
		e.st.loopVars.set(key, name)
	}
	const snap = e.snapshot()
	const positive = e.positive
	const body = e.explore(() => {
		// the variables have other values in the next iteration and after the loop
		e.positive = new Set(positive)
		const cont = spec.iteration(true)
		e.writeBackLoopVars()
		e.emit({ k: cont ? "continue" : "break" })
	})
	e.positive = positive
	e.restore(snap)
	for (const key of changed) e.st.loopVars.delete(key)
	e.emit({ k: "loop", body })
}

// ------------------------------------------------------------------------------------------ //

export function installLoops(e: Engine): void {
	// \pgfmathloop <body> \repeatpgfmathloop: the body ends with an open \if whose \fi comes from
	// the loop, exactly as in pgfmathutil.code.tex
	e.defineNative("pgfmathloop", () => {
		const body = e.readDelimited([cs("repeatpgfmathloop")], cs("pgfmathloop"))
		let counterVar: string | undefined
		e.defMacro("pgfmathcounter", strToks("1"))
		runLoop(e, {
			label: "\\pgfmathloop",
			setupSymbolic: () => {
				counterVar = e.newVar("counter")
				const m = e.meaning("pgfmathcounter")
				const cur = m && m.t === "macro" ? Number(toksToString(m.body)) : 1
				e.emit({ k: "let", name: counterVar, v: cur })
				e.defMacro("pgfmathcounter", [{ k: "sym", v: variable(counterVar) }])
			},
			iteration: (symbolic) => {
				let cont = false
				const next = mark("pgfmathloop-next", () => {
					cont = true
					if (symbolic) e.emit({ k: "set", name: counterVar!, v: op("+", variable(counterVar!), 1) })
					else {
						const m = e.meaning("pgfmathcounter")
						const n = m && m.t === "macro" ? Number(toksToString(m.body)) : 1
						e.defMacro("pgfmathcounter", strToks(String(n + 1)))
					}
				})
				untilMark(e, next, () => e.execToks([...body, cs("relax"), next, cs("fi")]))
				return cont
			},
		})
	})

	// plain TeX: \loop <body> \repeat, with \iterate = \body \let\next\iterate \else ... \fi
	e.defineNative("loop", () => {
		const body = e.readDelimited([cs("repeat")], cs("loop"))
		runLoop(e, {
			label: "\\loop",
			iteration: () => {
				let cont = false
				const next = mark("loop-next", () => (cont = true))
				untilMark(e, next, () => e.execToks([...body, next, cs("else"), cs("fi")]))
				return cont
			},
		})
	})

	e.defineNative("foreach", () => foreach(e))
}

/** \foreach <vars> [options] in {list} {body} */
function foreach(e: Engine): void {
	// variables (and options) up to the keyword "in"
	const vars: Tok[] = []
	let options: Tok[] | undefined
	for (;;) {
		let t = e.needTok()
		while (isSpace(t)) t = e.needTok()
		if (t.k === "ch" && t.c === "[") {
			options = e.readDelimited([{ k: "ch", c: "]", cat: 12 }], cs("foreach"))
			continue
		}
		if (t.k === "ch" && t.c === "i") {
			const n = e.needTok()
			if (n.k === "ch" && n.c === "n") break
			throw new TexError("\\foreach: expected `in`")
		}
		vars.push(t)
	}
	const varToks = vars.filter((t) => t.k === "cs")
	let countVar: Tok | undefined
	if (options) {
		const m = /count\s*=\s*/.exec(toksToString(options))
		if (m) countVar = options.find((t) => t.k === "cs")
	}
	// the list: a group, or a macro that expands to the list
	let listToks = e.readArg()
	listToks = e.expandFully(listToks)
	const body = e.readArg()

	const items = splitTop(listToks, ",")
		.map(trim)
		.filter((x) => x.length)
	const dots = items.findIndex((x) => toksToString(x).trim() === "...")
	const run = (values: Tok[][], index: number) => {
		e.beginGroup("simple")
		if (varToks.length === 1) e.setMeaningTok(varToks[0] as never, { t: "macro", params: [], body: values[0] })
		else {
			const parts = splitTop(values[0], "/")
			varToks.forEach((v, i) =>
				e.setMeaningTok(v as never, { t: "macro", params: [], body: parts[i] ?? parts[parts.length - 1] })
			)
		}
		if (countVar) e.setMeaningTok(countVar as never, { t: "macro", params: [], body: strToks(String(index)) })
		e.execToks(body)
		e.endGroup("simple")
	}

	if (dots < 0) {
		// explicit list
		items.forEach((it, i) => run([it], i + 1))
		return
	}
	if (dots === 0 || dots === items.length - 1) throw new TexError("\\foreach: ... needs a start and an end")
	const before = items.slice(0, dots).map((x) => pgfmathParse(e, x))
	const end = pgfmathParse(e, items[dots + 1])
	if (items.length > dots + 2) throw new TexError("\\foreach: items after the range are not supported")
	const start = before[before.length >= 2 ? before.length - 2 : 0]
	// explicit items before the range start (e.g. 1,2,4,...) are not supported beyond the step
	const step: V =
		before.length >= 2 ?
			op("-", before[before.length - 1], before[before.length - 2])
		:	op("?:", op("<", end, start), -1, 1)
	const first = before.length >= 2 ? before[before.length - 2] : before[0]
	if (isNum(first) && isNum(end) && isNum(step)) {
		if (step === 0) throw new TexError("\\foreach: zero step")
		let i = 1
		for (let x = first; step > 0 ? x <= end + 1e-9 : x >= end - 1e-9; x += step) {
			run([strToks(Number.isInteger(x) ? String(x) : formatNum(x))], i++)
			if (i > MAX_ITERATIONS) throw new TexError("\\foreach: too many iterations")
		}
		return
	}
	// symbolic range: a loop in the generated code
	if (countVar) throw new TexError("\\foreach: count with a symbolic range is not supported yet")
	let iv = "",
		sv = ""
	summarize(e, {
		label: "\\foreach",
		setupSymbolic: () => {
			iv = e.newVar("i")
			sv = e.newVar("step")
			e.emit({ k: "let", name: sv, v: step })
			e.emit({ k: "let", name: iv, v: first })
		},
		iteration: () => {
			const i = variable(iv)
			const s = variable(sv)
			e.emit({
				k: "if",
				c: op("?:", op(">", s, 0), op(">", i, end), op("<", i, end)),
				t: [{ k: "break" }],
				f: [],
			})
			run([[{ k: "sym", v: i }]], 0)
			e.emit({ k: "set", name: iv, v: op("+", i, s) })
			return true
		},
	})
}
