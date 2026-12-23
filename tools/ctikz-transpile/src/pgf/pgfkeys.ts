import { paramsInBody, TexError, type Engine } from "../tex/engine.ts"
import { CAT, ch, cs, isBgroup, isEgroup, isSpace, strToks, toksToString, type Tok } from "../tex/tokens.ts"

// pgfkeys, implemented natively. Storage follows pgfkeys itself: the value of key K is the macro
// `pgfk@K`, its code `pgfk@K/.@cmd` (parameters `#1\pgfeov`) and its default `pgfk@K/.@def`.
// CircuiTikZ reads these names directly in a few places, so they must match.

const EOV = cs("pgfeov")
const NOVALUE = cs("pgfkeysnovalue")

export class PgfKeys {
	defaultPath = "/"
	/** `.search also` lists per path (set at load time only) */
	searchAlso = new Map<string, string[]>()
	unknownLog: string[] = []
	e: Engine

	constructor(e: Engine) {
		this.e = e
		const N = (name: string, fn: () => void) => e.defineNative(name, fn)
		N("pgfkeys", () => this.run(e.readArg(), "/"))
		N("pgfqkeys", () => {
			const path = e.expandToString(e.readArg())
			this.run(e.readArg(), path)
		})
		N("pgfkeysalso", () => this.process(e.readArg()))
		N("pgfqkeysalso", () => {
			const path = e.expandToString(e.readArg())
			const saved = this.defaultPath
			this.defaultPath = path
			this.process(e.readArg())
			this.defaultPath = saved
		})
		N("pgfkeyssetvalue", () => {
			const key = e.expandToString(e.readArg())
			e.defMacro(`pgfk@${key}`, e.readArg())
		})
		N("pgfkeyslet", () => {
			const key = e.expandToString(e.readArg())
			const t = e.readArg()[0]
			e.setMeaning(`pgfk@${key}`, e.meaningOf(t))
		})
		N("pgfkeysgetvalue", () => {
			const key = e.expandToString(e.readArg())
			const t = e.readArg()[0]
			if (t.k !== "cs") throw new TexError("\\pgfkeysgetvalue needs a macro")
			e.setMeaningTok(t, e.meaning(`pgfk@${key}`) ?? { t: "prim", name: "relax" })
		})
		N("pgfkeysdef", () => {
			const key = e.expandToString(e.readArg())
			this.defineCode(key, e.readArg(), 1)
		})
		// internal helpers used by generated key code
		N("ctz@pgfkeys@cd", () => {
			this.defaultPath = e.expandToString(e.readArg())
		})
		N("ctz@pgfkeys@choice", () => {
			const path = e.expandToString(e.readArg())
			const value = this.readUntilEov()
			const v = toksToString(e.expandFully(value)).trim()
			this.handleKey(`${path}/${v}`, undefined)
		})
		N("ctz@pgfkeys@if", () => {
			const name = e.expandToString(e.readArg())
			const v = toksToString(e.expandFully(this.readUntilEov())).trim()
			if (v !== "true" && v !== "false") throw new TexError(`boolean key needs true or false, got ${v}`)
			e.execToks([cs(`${name}${v}`)])
		})
	}

	private readUntilEov(): Tok[] {
		const out: Tok[] = []
		let depth = 0
		for (;;) {
			const t = this.e.needTok()
			if (depth === 0 && t.k === "cs" && t.name === "pgfeov") return out
			if (isBgroup(t)) depth++
			if (isEgroup(t)) depth--
			out.push(t)
		}
	}

	run(list: Tok[], path: string): void {
		const saved = this.defaultPath
		this.defaultPath = path
		try {
			this.process(list)
		} finally {
			this.defaultPath = saved
		}
	}

	/** Process a key list with the current default path. */
	process(list: Tok[]): void {
		for (const item of splitTop(list, ",")) {
			const trimmed = trim(item)
			if (!trimmed.length) continue
			const eq = indexTop(trimmed, "=")
			const keyToks = eq < 0 ? trimmed : trimmed.slice(0, eq)
			const value = eq < 0 ? undefined : stripBraces(trim(trimmed.slice(eq + 1)))
			const key = this.e.expandToString(keyToks)
			this.handleKey(this.absolute(key), value)
		}
	}

	absolute(key: string): string {
		if (key.startsWith("/")) return key
		return this.defaultPath === "/" ? `/${key}` : `${this.defaultPath}/${key}`
	}

	handleKey(full: string, value: Tok[] | undefined): void {
		const slash = full.lastIndexOf("/")
		const last = full.slice(slash + 1)
		const path = full.slice(0, slash) || "/"
		const e = this.e
		// a key that is defined wins over a handler of the same name
		if (e.isDefined(`pgfk@${full}/.@cmd`)) return this.callCode(full, value)
		if (last.startsWith(".") && this.handler(last, path, value)) return
		if (e.isDefined(`pgfk@${full}`)) {
			if (value !== undefined) e.defMacro(`pgfk@${full}`, value)
			return
		}
		if (this.trySearchAlso(full, value)) return
		this.unknown(full, value)
	}

	private callCode(full: string, value: Tok[] | undefined): void {
		const e = this.e
		let v = value
		if (v === undefined) {
			const def = e.meaning(`pgfk@${full}/.@def`)
			v = def && def.t === "macro" ? def.body : [NOVALUE]
		}
		e.execToks([cs(`pgfk@${full}/.@cmd`), ...v, EOV])
	}

	private trySearchAlso(full: string, value: Tok[] | undefined): boolean {
		// find the deepest prefix with a `.search also` list
		let prefix = full.slice(0, full.lastIndexOf("/"))
		while (prefix) {
			const list = this.searchAlso.get(prefix)
			if (list) {
				const rel = full.slice(prefix.length + 1)
				for (const p of list) {
					const cand = `${p}/${rel}`
					if (this.isKnown(cand)) {
						this.handleKey(cand, value)
						return true
					}
				}
				return false
			}
			prefix = prefix.slice(0, prefix.lastIndexOf("/"))
		}
		return false
	}

	private isKnown(full: string): boolean {
		const e = this.e
		if (e.isDefined(`pgfk@${full}/.@cmd`) || e.isDefined(`pgfk@${full}`)) return true
		const last = full.slice(full.lastIndexOf("/") + 1)
		return last.startsWith(".")
	}

	private unknown(full: string, value: Tok[] | undefined): void {
		// TikZ keys and arrow tips we don't implement: they do not affect the shapes we generate
		if (full.startsWith("/tikz/") || full.startsWith("/pgf/")) {
			this.unknownLog.push(`${full}${value ? `=${toksToString(value)}` : ""}`)
			return
		}
		throw new TexError(`unknown pgfkeys key ${full} at ${this.e.where()}`)
	}

	/** Define the code of a key with `n` undelimited parameters followed by \pgfeov. */
	defineCode(path: string, body: Tok[], n: number, params?: Tok[]): void {
		const p: Tok[] = params ?? Array.from({ length: n }, (_, i) => ({ k: "param" as const, n: i + 1 }))
		this.e.setMeaning(`pgfk@${path}/.@cmd`, {
			t: "macro",
			params: [...p, EOV],
			body: paramsInBody(body),
			long: true,
		})
	}

	private codeBody(path: string): Tok[] {
		const m = this.e.meaning(`pgfk@${path}/.@cmd`)
		return m && m.t === "macro" ? m.body : []
	}

	private handler(h: string, path: string, value: Tok[] | undefined): boolean {
		const e = this.e
		const v = value ?? []
		const also = (list: Tok[]): Tok[] => [cs("pgfkeysalso"), ch("{", CAT.bgroup), ...list, ch("}", CAT.egroup)]
		switch (h) {
			case ".cd":
				this.defaultPath = path
				return true
			case ".initial":
				e.defMacro(`pgfk@${path}`, v)
				return true
			case ".code":
				this.defineCode(path, v, 1)
				return true
			case ".ecode":
				this.defineCode(path, e.expandFully(v), 1)
				return true
			case ".code 2 args":
				this.defineCode(path, v, 2)
				return true
			case ".code n args": {
				const [n, body] = groups(v, 2)
				this.defineCode(path, body, Number(toksToString(n).trim()))
				return true
			}
			case ".code args": {
				const [params, body] = groups(v, 2)
				this.defineCode(path, body, 0, paramsInBody(params))
				return true
			}
			case ".add code":
			case ".prefix code":
			case ".append code": {
				let pre: Tok[] = [],
					post: Tok[] = []
				if (h === ".add code") [pre, post] = groups(v, 2)
				else if (h === ".prefix code") pre = v
				else post = v
				const m = e.meaning(`pgfk@${path}/.@cmd`)
				const params = m && m.t === "macro" ? m.params : [{ k: "param" as const, n: 1 }, EOV]
				const old = this.codeBody(path)
				e.setMeaning(`pgfk@${path}/.@cmd`, {
					t: "macro",
					params,
					body: [...paramsInBody(pre), ...old, ...paramsInBody(post)],
					long: true,
				})
				return true
			}
			case ".style":
				this.defineCode(path, also(v), 1)
				return true
			case ".estyle":
				this.defineCode(path, also(e.expandFully(v)), 1)
				return true
			case ".style 2 args":
				this.defineCode(path, also(v), 2)
				return true
			case ".style n args": {
				const [n, body] = groups(v, 2)
				this.defineCode(path, also(body), Number(toksToString(n).trim()))
				return true
			}
			case ".style args": {
				const [params, body] = groups(v, 2)
				this.defineCode(path, also(body), 0, paramsInBody(params))
				return true
			}
			case ".append style":
			case ".prefix style": {
				const m = e.meaning(`pgfk@${path}/.@cmd`)
				const params = m && m.t === "macro" ? m.params : [{ k: "param" as const, n: 1 }, EOV]
				const old = this.codeBody(path)
				const add = also(paramsInBody(v))
				e.setMeaning(`pgfk@${path}/.@cmd`, {
					t: "macro",
					params,
					body: h === ".append style" ? [...old, ...add] : [...add, ...old],
					long: true,
				})
				return true
			}
			case ".is family":
				this.defineCode(path, [cs("ctz@pgfkeys@cd"), ...braced(strToks(path))], 1)
				return true
			case ".is choice":
				e.setMeaning(`pgfk@${path}/.@cmd`, {
					t: "macro",
					params: [{ k: "param", n: 1 }, EOV],
					body: [cs("ctz@pgfkeys@choice"), ...braced(strToks(path)), { k: "param", n: 1 }, EOV],
					long: true,
				})
				return true
			case ".is if": {
				const name = e.expandToString(v)
				e.setMeaning(`pgfk@${path}/.@cmd`, {
					t: "macro",
					params: [{ k: "param", n: 1 }, EOV],
					body: [cs("ctz@pgfkeys@if"), ...braced(strToks(name)), { k: "param", n: 1 }, EOV],
					long: true,
				})
				e.defMacro(`pgfk@${path}/.@def`, strToks("true"))
				return true
			}
			case ".default":
				e.defMacro(`pgfk@${path}/.@def`, v)
				return true
			case ".store in": {
				const t = v.find((x) => !isSpace(x))!
				this.defineCode(
					path,
					[cs("def"), t, ch("{", CAT.bgroup), ch("#", CAT.param), ch("1"), ch("}", CAT.egroup)],
					1
				)
				return true
			}
			case ".estore in": {
				const t = v.find((x) => !isSpace(x))!
				this.defineCode(
					path,
					[cs("edef"), t, ch("{", CAT.bgroup), ch("#", CAT.param), ch("1"), ch("}", CAT.egroup)],
					1
				)
				return true
			}
			case ".get": {
				const t = v.find((x) => !isSpace(x))!
				if (t.k !== "cs") throw new TexError(".get needs a macro")
				e.setMeaningTok(t, e.meaning(`pgfk@${path}`) ?? { t: "macro", params: [], body: [] })
				return true
			}
			case ".search also": {
				const list = splitTop(stripBraces(trim(v)), ",")
					.map((x) => e.expandToString(x))
					.filter((x) => x)
				this.searchAlso.set(path, list)
				return true
			}
			case ".expanded":
				this.handleKey(path, e.expandFully(v))
				return true
			case ".expand once":
				this.handleKey(path, expandOnce(e, v))
				return true
			case ".value required":
			case ".value forbidden":
			case ".tip":
			case ".unknown":
			case ".try":
			case ".retry":
			case ".lastretry":
				return true
			case ".forward to": {
				const target = e.expandToString(v)
				this.defineCode(
					path,
					[cs("pgfkeysalso"), ...braced([...strToks(target), ch("="), ch("#", CAT.param), ch("1")])],
					1
				)
				return true
			}
		}
		return false
	}
}

/** The tokens after expanding the first one once (`.expand once`). */
function expandOnce(e: Engine, v: Tok[]): Tok[] {
	const first = v[0]
	if (!first || !e.isExpandable(first)) return v
	const end: Tok = { k: "mark", run: () => {}, label: "expand-once-end" }
	e.pushToks([...v.slice(1), end])
	e.expandTok(first as never)
	const out: Tok[] = []
	for (let t = e.needTok(); t !== end; t = e.needTok()) out.push(t)
	return out
}

function braced(t: Tok[]): Tok[] {
	return [ch("{", CAT.bgroup), ...t, ch("}", CAT.egroup)]
}

export function trim(t: Tok[]): Tok[] {
	let a = 0,
		b = t.length
	while (a < b && (isSpace(t[a]) || (t[a].k === "cs" && (t[a] as { name: string }).name === "par"))) a++
	while (b > a && (isSpace(t[b - 1]) || (t[b - 1].k === "cs" && (t[b - 1] as { name: string }).name === "par"))) b--
	return t.slice(a, b)
}

/** Remove one pair of braces around the whole list. */
export function stripBraces(t: Tok[]): Tok[] {
	if (t.length < 2 || !isBgroup(t[0]) || !isEgroup(t[t.length - 1])) return t
	let d = 0
	for (let i = 0; i < t.length; i++) {
		if (isBgroup(t[i])) d++
		else if (isEgroup(t[i])) d--
		if (d === 0 && i < t.length - 1) return t
	}
	return t.slice(1, -1)
}

/** Split at a character on brace level 0. */
export function splitTop(t: Tok[], c: string): Tok[][] {
	const out: Tok[][] = [[]]
	let d = 0
	for (const x of t) {
		if (isBgroup(x)) d++
		else if (isEgroup(x)) d--
		if (d === 0 && x.k === "ch" && x.c === c && x.cat !== CAT.bgroup) {
			out.push([])
			continue
		}
		out[out.length - 1].push(x)
	}
	return out
}

function indexTop(t: Tok[], c: string): number {
	let d = 0
	for (let i = 0; i < t.length; i++) {
		const x = t[i]
		if (isBgroup(x)) d++
		else if (isEgroup(x)) d--
		if (d === 0 && x.k === "ch" && x.c === c && x.cat === CAT.other) return i
	}
	return -1
}

/** The first n brace groups of a token list. */
export function groups(t: Tok[], n: number): Tok[][] {
	const out: Tok[][] = []
	let i = 0
	while (out.length < n && i < t.length) {
		while (i < t.length && isSpace(t[i])) i++
		if (!isBgroup(t[i])) {
			out.push(t[i] ? [t[i]] : [])
			i++
			continue
		}
		let d = 0
		const start = i
		for (; i < t.length; i++) {
			if (isBgroup(t[i])) d++
			else if (isEgroup(t[i]) && --d === 0) break
		}
		out.push(t.slice(start + 1, i))
		i++
	}
	while (out.length < n) out.push([])
	return out
}
