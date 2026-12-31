import { exprToString, input, isNum, op, type V } from "../ir.ts"
import { TexError, valueToks, type Engine } from "../tex/engine.ts"
import { CAT, ch, cs, strToks, toksToString, type Tok } from "../tex/tokens.ts"
import type { Pgf } from "./pgf.ts"

type Cm = ReturnType<Pgf["cm"]>

const sameCm = (m: Cm, c: Cm): boolean =>
	(["a", "b", "c", "d", "tx", "ty"] as const).every((k) => exprToString(m[k]) === exprToString(c[k]))

/** tokens in braces */
const group = (toks: Tok[]): Tok[] => [ch("{", CAT.bgroup), ...toks, ch("}", CAT.egroup)]

const BUILTIN = new Set(["circle", "rectangle", "coordinate"])

// \pgfdeclareshape and its commands. Declaring a shape records its parts; instantiating it
// (for the drawing or for one anchor) follows \pgfmultipartnode in pgfmoduleshapes.code.tex.

interface Saved {
	kind: "anchor" | "dimen" | "macro"
	cs: Tok
	code: Tok[]
}

export interface Shape {
	name: string
	saved: Saved[]
	anchors: Map<string, Tok[]>
	border?: Tok[]
	parts: Partial<Record<Part, Tok[]>>
	/** where the declaration starts and ends ("file:line"), for the provenance header */
	from?: string
	to?: string
}

type Part = "bbg" | "bg" | "fbg" | "bfg" | "fg" | "ffg"
const PARTS: Part[] = ["bbg", "bg", "fbg", "bfg", "fg", "ffg"]
const PART_COMMANDS: Record<string, Part> = {
	behindbackgroundpath: "bbg",
	backgroundpath: "bg",
	beforebackgroundpath: "fbg",
	behindforegroundpath: "bfg",
	foregroundpath: "fg",
	beforeforegroundpath: "ffg",
}

const braced = (t: Tok[]): Tok[] => [ch("{", CAT.bgroup), ...t, ch("}", CAT.egroup)]

/** the input name of the number in an anchor family (`in <n>`), see Shapes.anchorFamilies */
export const INDEX = "@index"

/** Numbered anchors that a shape defines when a node is created: as families, or one by one. */
export interface NodeAnchors {
	/** `prefix<n>`: the anchor code with the number as the symbolic input INDEX */
	families: { prefix: string; code: Tok[]; members: Map<string, Tok[]> }[]
	/** anchors that are not part of a family (as defined at the defaults) */
	single: Map<string, Tok[]>
}

const isDigit = (t: Tok) => t.k === "ch" && t.cat === CAT.other && /\d/.test(t.c)

export class Shapes {
	shapes = new Map<string, Shape>()
	private current: Shape | undefined
	e: Engine
	pgf: Pgf

	constructor(e: Engine, pgf: Pgf) {
		this.e = e
		this.pgf = pgf
		// named nodes are state: a join of branches that drew different sub-nodes must fail, except
		// for a node that only one branch drew (a pin's negation circle): it stays, as a reference on
		// the other path would be an error in TeX
		type Nodes = Map<string, { shape: Shape; cm: Cm }>
		e.extState.push({
			save: () => new Map(this.nodes),
			restore: (v) => (this.nodes = new Map(v as Nodes)),
			equal: (a, b) => {
				const [x, y] = [a as Nodes, b as Nodes]
				if (x.size !== y.size) return false
				for (const [k, n] of x) {
					const m = y.get(k)
					if (!m || m.shape !== n.shape || JSON.stringify(m.cm) !== JSON.stringify(n.cm)) return false
				}
				return true
			},
			merge: (a, b) => {
				const [x, y] = [a as Nodes, b as Nodes]
				const out = new Map(x)
				for (const [k, n] of y) {
					const m = x.get(k)
					if (!m) out.set(k, n)
					else if (m.shape !== n.shape || JSON.stringify(m.cm) !== JSON.stringify(n.cm)) return undefined
				}
				return out
			},
		})
		const N = (name: string, fn: () => void) => e.defineNative(name, fn)
		const cur = () => {
			if (!this.current) throw new TexError(`shape command outside of \\pgfdeclareshape at ${e.where()}`)
			return this.current
		}
		N("pgfdeclareshape", () => {
			const from = e.whereCommand()
			const name = e.expandToString(e.readArg())
			const body = e.readArg()
			const shape: Shape = { name, saved: [], anchors: new Map(), parts: {}, from, to: e.where() }
			this.shapes.set(name, shape)
			const outer = this.current
			this.current = shape
			e.beginGroup("native")
			e.defMacro("pgf@sm@shape@name", strToks(name))
			e.defMacro(`pgf@sh@s@${name}`, [], true)
			shape.anchors.set("text", [cs("pgfpointorigin")])
			try {
				e.execToks(body)
			} finally {
				e.endGroup("native")
				this.current = outer
			}
		})
		const saved = (kind: Saved["kind"]) => () => {
			const t = e.readArg()[0]
			cur().saved.push({ kind, cs: t, code: e.readArg() })
		}
		N("savedanchor", saved("anchor"))
		N("saveddimen", saved("dimen"))
		N("savedmacro", saved("macro"))
		N("anchor", () => {
			const name = e.expandToString(e.readArg())
			const code = e.readArg()
			cur().anchors.set(name, code)
			e.defMacro(`pgf@anchor@${cur().name}@${name}`, code, true)
		})
		N("deferredanchor", () => {
			const name = e.expandToString(e.readArg())
			cur().anchors.set(name, e.readArg())
		})
		N("anchorborder", () => {
			cur().border = e.readArg()
		})
		for (const [cmd, part] of Object.entries(PART_COMMANDS)) {
			N(cmd, () => {
				cur().parts[part] = e.readArg()
				e.defMacro(`pgf@sh@${part}@${cur().name}`, [], true)
			})
		}
		// \pgfnode{shape}{anchor}{text}{name}{usage}: a node inside a shape (e.g. a sub-symbol)
		N("pgfnode", () => {
			const shapeToks = e.expandFully(e.readArg())
			const choice = shapeToks.length === 1 && shapeToks[0].k === "sym" ? shapeToks[0].v : undefined
			if (choice && !isNum(choice) && choice.k === "op" && choice.op === "?:") {
				// A shape that depends on an option: a conditional with a node in each branch. Without the name, which
				// could not stand for both: a reference to it fails.
				const [anchor, text, , usage] = [1, 2, 3, 4].map(() => e.readArg())
				const rest = [anchor, text, [], usage].flatMap(group)
				const node = (shape: V) => [cs("pgfnode"), ...group([{ k: "sym", v: shape }]), ...rest]
				const [c, yes, no] = choice.a
				e.pushToks([cs("ctz@ifvalue"), { k: "sym", v: c }, ...node(yes), cs("else"), ...node(no), cs("fi")])
				return
			}
			const shapeName = e.expandToString(shapeToks).trim()
			const anchor = e.expandToString(e.readArg()).trim() || "center"
			const text = e.readArg()
			// a name built from a symbolic count (`\thisshape-out \the\count` in a loop over the
			// channels) can't be known: the node is drawn without a name; a reference to it fails
			const nameToks = e.readArg()
			let name: string
			try {
				name = e.expandToString(nameToks).trim()
			} catch (err) {
				if (!(err instanceof TexError) || !err.message.includes("must be known at build time")) throw err
				name = ""
			}
			const usage = e.readArg()
			if (toksToString(text).trim()) {
				if (!BUILTIN.has(shapeName) || anchor !== "center")
					throw new TexError(`text in a node of shape ${shapeName}, anchor ${anchor} at ${e.where()}`)
				// centered, as the node's margins are the same on both sides
				this.pgf.text(text, "center", "center")
			}
			// PGF's own shapes are only used without a path (text only, centered): nothing to draw
			if (BUILTIN.has(shapeName) && !toksToString(usage).trim() && !name && anchor === "center") return
			this.drawNode(this.get(shapeName), anchor, usage, name)
		})
		// \pgfpointshapeborder{node}{point}: where the line from the node's center to the point
		// (in the current coordinates) leaves the node; uses the shape's \anchorborder
		N("pgfpointshapeborder", () => {
			const name = e.expandToString(e.readArg()).trim()
			const node = this.nodes.get(name)
			if (!node) throw new TexError(`\\pgfpointshapeborder of unknown node ${name} at ${e.where()}`)
			const target = this.toNode(node.cm, this.pgf.evalPoint(e.readArg()))
			const c = this.anchor(node.shape, "center")
			const b = this.border(node.shape, { x: op("-", target.x, c.x), y: op("-", target.y, c.y) })
			this.pgf.setPoint(this.fromNode(node.cm, b))
		})
		// \pgfpointanchor{node}{anchor} of a node drawn inside this shape, in the current coordinates
		N("pgfpointanchor", () => {
			const name = e.expandToString(e.readArg()).trim()
			const anchor = e.expandToString(e.readArg()).trim()
			const node = this.nodes.get(name)
			if (!node) throw new TexError(`\\pgfpointanchor of unknown node ${name} at ${e.where()}`)
			const p = this.anchor(node.shape, anchor)
			this.pgf.setPoint(this.fromNode(node.cm, p))
		})
		N("nodeparts", () => {
			e.readArg()
		})
		// inheritance: \inheritX[from=shape]
		const from = (): Shape => {
			const opt = e.readOptArg()
			const m = opt && /from\s*=\s*(.+)/.exec(toksToString(e.expandFully(opt)))
			const s = m && this.shapes.get(m[1].trim())
			if (!s) throw new TexError(`inherit from unknown shape at ${e.where()}`)
			return s
		}
		N("inheritsavedanchors", () => cur().saved.push(...from().saved))
		N("inheritanchor", () => {
			const s = from()
			const name = e.expandToString(e.readArg())
			const code = s.anchors.get(name)
			if (!code) throw new TexError(`shape ${s.name} has no anchor ${name}`)
			cur().anchors.set(name, code)
			e.defMacro(`pgf@anchor@${cur().name}@${name}`, code, true)
		})
		N("inheritanchorborder", () => {
			cur().border = from().border
		})
		for (const [cmd, part] of Object.entries(PART_COMMANDS)) {
			N(`inherit${cmd}`, () => {
				const code = from().parts[part]
				if (code) cur().parts[part] = code
			})
		}
		N("inheritnodeparts", () => {
			from()
		})
	}

	get(name: string): Shape {
		const s = this.shapes.get(name)
		if (!s) throw new TexError(`unknown shape ${name}`)
		return s
	}

	/** Compute the saved anchors, dimensions and macros, as \pgfmultipartnode does. */
	private computeSaved(shape: Shape): void {
		const e = this.e
		// like \pgf@sh@resavedmacro: a saved macro is stored fully expanded (\edef), so
		// `\def\inputs{\the\pgf@circ@count@a}` keeps the count as it was. PGF installs the
		// stored macros after all saved items, so later items still see the code's own definition.
		const macros: [Tok, Tok[]][] = []
		for (const s of shape.saved) {
			if (s.kind === "macro") {
				e.setMeaningTok(s.cs as never, { t: "macro", params: [], body: [] })
				e.execToks([...s.code, cs("relax")])
				macros.push([s.cs, e.expandFully([s.cs])])
				continue
			}
			const p = this.pgf.evalPoint(s.code)
			// PGF sets \pgf@x (and \pgf@y for an anchor) globally: the next saved item starts with
			// them (inst amp's \left only sets \pgf@y and keeps \northwest's x)
			this.pgf.setPoint(s.kind === "anchor" ? p : { x: p.x, y: this.pgf.evalPoint([]).y })
			const body =
				s.kind === "anchor" ?
					[cs("pgfqpoint"), ...braced(valueToks(p.x, "pt")), ...braced(valueToks(p.y, "pt"))]
				:	valueToks(p.x, "pt")
			e.setMeaningTok(s.cs as never, { t: "macro", params: [], body })
		}
		for (const [t, body] of macros) e.setMeaningTok(t as never, { t: "macro", params: [], body })
	}

	private begin(shape: Shape): void {
		const e = this.e
		e.beginGroup("native")
		e.defMacro("pgf@sm@shape@name", strToks(shape.name))
		this.pgf.interruptPath(() => this.computeSaved(shape))
	}

	/** The drawing of a node of this shape (no text). `usage` is used for the background path. */
	draw(shape: Shape, usage: Tok[] = []): void {
		const e = this.e
		this.begin(shape)
		for (const part of PARTS) {
			const code = shape.parts[part]
			if (!code) continue
			if (part === "bg" || part === "fg") {
				// TikZ uses the node path; a node without `draw` discards it
				e.execToks(code)
				e.execToks([
					cs("pgfusepath"),
					ch("{", CAT.bgroup),
					...(part === "bg" && usage.length ? usage : strToks("discard")),
					ch("}", CAT.egroup),
				])
			} else e.execToks([cs("pgfscope"), ...code, cs("endpgfscope")])
		}
		e.endGroup("native")
	}

	/** A node as \pgfnode places it: shifted so that `anchor` is at the origin. */
	drawNode(shape: Shape, anchor = "center", usage: Tok[] = [], name = ""): void {
		const e = this.e
		e.beginGroup("native")
		const p = this.anchor(shape, anchor)
		this.pgf.concat(1, 0, 0, 1, op("neg", p.x), op("neg", p.y))
		// the map is in the snapshots (see the constructor): forks and joins see their own nodes
		if (name) this.nodes.set(name, { shape, cm: this.pgf.cm() })
		this.draw(shape, usage)
		e.endGroup("native")
	}

	/** Named nodes drawn by \pgfnode in the current shape, with their transformation. */
	private nodes = new Map<string, { shape: Shape; cm: Cm }>()

	/** A point in a node's coordinates, seen from the current transformation. */
	private fromNode(m: Cm, p: { x: V; y: V }): { x: V; y: V } {
		const c = this.pgf.cm()
		if (sameCm(m, c)) return p
		const mul = (a: V, b: V) => op("*", a, b)
		const dx = op("-", op("+", op("+", mul(m.a, p.x), mul(m.c, p.y)), m.tx), c.tx)
		const dy = op("-", op("+", op("+", mul(m.b, p.x), mul(m.d, p.y)), m.ty), c.ty)
		const det = op("-", mul(c.a, c.d), mul(c.b, c.c))
		return {
			x: op("/", op("-", mul(c.d, dx), mul(c.c, dy)), det),
			y: op("/", op("-", mul(c.a, dy), mul(c.b, dx)), det),
		}
	}

	/** A point in the current coordinates, in a node's coordinates. */
	private toNode(m: Cm, p: { x: V; y: V }): { x: V; y: V } {
		const c = this.pgf.cm()
		if (sameCm(m, c)) return p
		const mul = (a: V, b: V) => op("*", a, b)
		// to the canvas, then through the inverse of the node's transformation
		const dx = op("-", op("+", op("+", mul(c.a, p.x), mul(c.c, p.y)), c.tx), m.tx)
		const dy = op("-", op("+", op("+", mul(c.b, p.x), mul(c.d, p.y)), c.ty), m.ty)
		const det = op("-", mul(m.a, m.d), mul(m.b, m.c))
		return {
			x: op("/", op("-", mul(m.d, dx), mul(m.c, dy)), det),
			y: op("/", op("-", mul(m.a, dy), mul(m.b, dx)), det),
		}
	}

	/** The shape's border point in direction `dir` from its center (its \anchorborder code). */
	border(shape: Shape, dir: { x: V; y: V }): { x: V; y: V } {
		if (!shape.border) throw new TexError(`shape ${shape.name} has no border anchor`)
		this.begin(shape)
		this.pgf.setPoint(dir)
		const p = this.pgf.interruptPath(() => this.pgf.evalPoint(shape.border!))
		this.e.endGroup("native")
		return p
	}

	/**
	 * Anchors that CircuiTikZ defines when a node is created (`\pgf@sh@s@<shape>`, e.g. a chip's
	 * `pin 1` … `pin 16` in a loop over the pin count), run concretely in the current state. Anchors
	 * named `prefix<n>` whose code differs only in that number form a family: one generated function
	 * for every n, as the count is an option. The state is restored afterwards.
	 */
	anchorFamilies(shape: Shape): NodeAnchors {
		const e = this.e
		const out: NodeAnchors = { families: [], single: new Map() }
		const m = e.meaning(`pgf@sh@s@${shape.name}`)
		if (!m || m.t !== "macro" || !m.body.length) return out
		const snap = e.snapshot()
		const defined = new Map<string, Tok[]>()
		try {
			this.begin(shape)
			const before = e.snapshot()
			e.execToks(m.body)
			const prefix = `pgf@anchor@${shape.name}@`
			for (const k of e.st.meanings.changedKeys(before.state.meanings)) {
				const d = e.st.meanings.get(k)
				const name = k.slice(prefix.length)
				if (k.startsWith(prefix) && d?.t === "macro" && !d.params.length && !shape.anchors.has(name))
					defined.set(name, d.body)
			}
		} catch (err) {
			if (!(err instanceof TexError)) throw err
			e.log.push(`${shape.name}: node anchors not transpiled (${err.message.slice(0, 80)})`)
		} finally {
			e.restore(snap)
		}
		const groups = new Map<string, { n: number; name: string; code: Tok[] }[]>()
		for (const [name, code] of defined) {
			const g = /^(.*?)(\d+)$/.exec(name)
			if (!g) {
				out.single.set(name, code)
				continue
			}
			groups.set(g[1], [...(groups.get(g[1]) ?? []), { n: Number(g[2]), name, code }])
		}
		for (const [prefix, members] of groups) {
			const code = familyCode(members)
			if (code) out.families.push({ prefix, code, members: new Map(members.map((x) => [x.name, x.code])) })
			else for (const x of members) out.single.set(x.name, x.code)
		}
		return out
	}

	/** The position of an anchor (sets \pgf@x, \pgf@y and returns them). */
	anchor(shape: Shape, name: string): { x: V; y: V } {
		const code = shape.anchors.get(name)
		if (!code) throw new TexError(`shape ${shape.name} has no anchor ${name}`)
		return this.anchorAt(shape, code)
	}

	/** The position that anchor code gives in a node of the shape. */
	anchorAt(shape: Shape, code: Tok[]): { x: V; y: V } {
		const e = this.e
		this.begin(shape)
		const p = this.pgf.interruptPath(() => this.pgf.evalPoint(code))
		e.endGroup("native")
		return p
	}
}

/**
 * The code of a family with the number as INDEX: two members with as many digits are compared, the
 * digit runs where they differ are the number. Every member must then follow; else undefined.
 */
function familyCode(members: { n: number; code: Tok[] }[]): Tok[] | undefined {
	const sorted = [...members].sort((a, b) => b.n - a.n)
	const a = sorted[0]
	const b = sorted.find((x) => x !== a && String(x.n).length === String(a.n).length)
	if (!b || a.code.length !== b.code.length) return undefined
	const index = new Set<number>()
	for (let i = 0; i < a.code.length; i++) {
		if (toksToString([a.code[i]]) === toksToString([b.code[i]])) continue
		if (!isDigit(a.code[i]) || !isDigit(b.code[i])) return undefined
		// the whole digit run
		let j = i
		while (j > 0 && isDigit(a.code[j - 1])) j--
		for (; j < a.code.length && isDigit(a.code[j]); j++) index.add(j)
	}
	if (!index.size) return undefined
	const code: Tok[] = []
	a.code.forEach((t, i) => {
		if (!index.has(i)) code.push(t)
		else if (!index.has(i - 1)) code.push({ k: "sym", v: input(INDEX) })
	})
	const subst = (n: number) => toksToString(code.flatMap((t) => (t.k === "sym" ? strToks(String(n)) : [t])))
	return members.every((x) => subst(x.n) === toksToString(x.code)) ? code : undefined
}

export { ch }
