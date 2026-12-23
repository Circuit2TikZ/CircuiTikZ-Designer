import { isNum, numeric, op } from "../ir.ts"
import { TexError, type Engine } from "../tex/engine.ts"
import { CAT, ch, cs, isSpace, SPACE, type CsTok, type Tok } from "../tex/tokens.ts"

// CircuiTikZ's pin lists (pgfcircutils.tex): `draw only pins=1,3,5-8` is parsed by
// \pgf@circ@set@list and tested by \pgf@circ@if@num@in@list. A list that is an option can't be
// parsed at build time, so these two are wrapped after loading: a symbolic list is kept as a
// marker and the value, and the test becomes the condition `inList(list, n)` (runtime.ts, which
// parses like CircuiTikZ). Concrete lists run the original TeX code.

const MARK = "ctz@symlist"
const braced = (t: Tok[]): Tok[] => [ch("{", CAT.bgroup), ...t, ch("}", CAT.egroup)]

export function installLists(e: Engine): void {
	e.setMeaning(MARK, { t: "prim", name: "relax" }, true)
	const wrap = (name: string, fn: (orig: CsTok) => void) => {
		const m = e.meaning(name)
		if (!m) throw new TexError(`lists: \\${name} is not defined (CircuiTikZ changed?)`)
		const orig = cs(`ctz@orig@${name}`)
		e.setMeaning(orig.name, m, true)
		e.defineNative(name, () => fn(orig))
	}
	// \pgf@circ@set@list\list{items}
	wrap("pgf@circ@set@list", (orig) => {
		const target = e.readArg()
		const items = e.readArg()
		const x = e.expandFully(items).filter((t) => !isSpace(t))
		if (target.length === 1 && target[0].k === "cs" && x.length === 1 && x[0].k === "sym" && !isNum(x[0].v)) {
			e.setMeaningTok(target[0], { t: "macro", params: [], body: [cs(MARK), x[0]] })
			return
		}
		e.pushToks([orig, ...target, ...braced(items)])
	})
	// \pgf@circ@if@num@in@list\list{number}{true}{false}
	wrap("pgf@circ@if@num@in@list", (orig) => {
		const list = e.readArg()
		const num = e.readArg()
		const m = list.length === 1 && list[0].k === "cs" ? e.meaningOf(list[0]) : undefined
		const body = m?.t === "macro" ? m.body : []
		const v = body[1]
		if (body.length !== 2 || body[0].k !== "cs" || body[0].name !== MARK || v?.k !== "sym") {
			e.pushToks([orig, ...list, ...braced(num)])
			return
		}
		e.pushToks([cs("numexpr"), ...num, cs("relax")])
		const n = numeric(e.scanInt())
		const yes = e.readArg()
		const no = e.readArg()
		// as a conditional, so that the two outcomes join like other conditionals
		e.pushToks([
			cs("ifnum"),
			{ k: "sym", v: op("inlist", v.v, n) },
			ch("=", CAT.other),
			ch("1", CAT.other),
			SPACE,
			...yes,
			cs("else"),
			...no,
			cs("fi"),
		])
	})
}
