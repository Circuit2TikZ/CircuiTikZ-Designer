import { TexError, type Engine } from "./engine.ts"
import { CAT, ch, isSpace, strToks, toksToString, type CsTok } from "./tokens.ts"

// Allocation and a few LaTeX/pgfutil helpers that are simpler natively than as TeX code.

export function installNatives(e: Engine): void {
	const N = (name: string, fn: () => void) => e.defineNative(name, fn)
	const csArg = (): CsTok => {
		const t = e.readArg().find((x) => x.k === "cs")
		if (!t) throw new TexError(`missing control sequence at ${e.where()}`)
		return t as CsTok
	}
	for (const kind of ["count", "dimen", "toks"] as const) {
		N(`new${kind}`, () => {
			const t = csArg()
			e.setMeaningTok(t, { t: "reg", kind, idx: e.allocReg(kind) }, true)
		})
	}
	N("newbox", () => e.setMeaningTok(csArg(), { t: "chardef", v: e.allocReg("box") }, true))
	N("newskip", () => e.setMeaningTok(csArg(), { t: "reg", kind: "dimen", idx: e.allocReg("dimen") }, true))
	N("newlength", () => e.setMeaningTok(csArg(), { t: "reg", kind: "dimen", idx: e.allocReg("dimen") }, true))
	N("newcounter", () => {
		const name = e.expandToString(e.readArg())
		e.setMeaning(`c@${name}`, { t: "reg", kind: "count", idx: e.allocReg("count") }, true)
	})
	// \newif\iffoo defines \iffoo, \footrue and \foofalse
	N("newif", () => {
		const t = csArg()
		if (!t.name.startsWith("if")) throw new TexError(`\\newif needs \\if..., got \\${t.name}`)
		const base = t.name.slice(2)
		e.setMeaning(t.name, { t: "prim", name: "iffalse" }, true)
		e.defMacro(`${base}true`, [{ k: "cs", name: "let" }, t, { k: "cs", name: "iftrue" }], true)
		e.defMacro(`${base}false`, [{ k: "cs", name: "let" }, t, { k: "cs", name: "iffalse" }], true)
	})
	// \pgfutil@trimspaces{x}: x without surrounding spaces, not expanded further (expandable)
	e.defineNative(
		"pgfutil@trimspaces",
		() => {
			const t = e.readArg()
			let i = 0,
				j = t.length
			while (i < j && isSpace(t[i])) i++
			while (j > i && isSpace(t[j - 1])) j--
			e.pushToks([{ k: "cs", name: "unexpanded" }, ch("{", CAT.bgroup), ...t.slice(i, j), ch("}", CAT.egroup)])
		},
		true
	)
	// \ctz@in@{a}{b}: is a in b? (sets \ifpgfutil@in@, like \pgfutil@in@)
	N("ctz@in@", () => {
		const a = toksToString(e.readArg())
		const b = toksToString(e.readArg())
		e.setMeaning("ifpgfutil@in@", { t: "prim", name: b.includes(a) ? "iftrue" : "iffalse" })
	})
}
