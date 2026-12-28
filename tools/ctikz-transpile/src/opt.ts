import { isNum, op, type Expr, type Stmt, type V } from "./ir.ts"

// Optimizations of the generated statements. The executor duplicates everything after a symbolic
// condition into both branches (tail duplication); tail merging undoes that where the branches
// meet again. CSE then hoists repeated expressions of the parameters into constants.

const key = (x: unknown): string => JSON.stringify(x)

/** Variables a statement list declares (let/query), at any depth. */
function declared(list: Stmt[], out = new Set<string>()): Set<string> {
	for (const s of list) {
		if (s.k === "let" || s.k === "query") out.add(s.name)
		else if (s.k === "if") {
			declared(s.t, out)
			declared(s.f, out)
		} else if (s.k === "loop") declared(s.body, out)
	}
	return out
}

function usedInValue(v: V | string, out: Set<string>): void {
	if (typeof v === "string" || isNum(v)) return
	if (v.k === "var") out.add(v.name.split(".")[0])
	else if (v.k === "op") v.a.forEach((a) => usedInValue(a, out))
}

function used(list: Stmt[], out = new Set<string>()): Set<string> {
	for (const s of list) {
		switch (s.k) {
			case "call":
				s.args.forEach((a) => usedInValue(a, out))
				break
			case "let":
			case "set":
				usedInValue(s.v, out)
				if (s.k === "set") out.add(s.name)
				break
			case "if":
				usedInValue(s.c, out)
				used(s.t, out)
				used(s.f, out)
				break
			case "loop":
				used(s.body, out)
				break
		}
	}
	return out
}

export function mergeTails(list: Stmt[]): Stmt[] {
	const out: Stmt[] = []
	for (const s0 of list) {
		if (s0.k === "loop") {
			out.push({ k: "loop", body: mergeTails(s0.body) })
			continue
		}
		if (s0.k !== "if") {
			out.push(s0)
			continue
		}
		const t = mergeTails(s0.t)
		const f = mergeTails(s0.f)
		// longest common suffix
		let n = 0
		while (n < t.length && n < f.length && key(t[t.length - 1 - n]) === key(f[f.length - 1 - n])) n++
		// the suffix may not use variables that the differing parts declare
		while (n > 0) {
			const suffix = t.slice(t.length - n)
			const decl = declared([...t.slice(0, t.length - n), ...f.slice(0, f.length - n)])
			const use = used(suffix)
			if (![...use].some((u) => decl.has(u))) break
			n--
		}
		const tt = t.slice(0, t.length - n)
		const ff = f.slice(0, f.length - n)
		if (tt.length || ff.length) out.push({ k: "if", c: s0.c, t: tt, f: ff })
		out.push(...t.slice(t.length - n))
	}
	return out
}

// ------------------------------------------------------------------------------------------ //

/** Whether an expression depends only on the parameters (so it can be computed up front). */
function pure(v: V): boolean {
	if (isNum(v)) return true
	if (v.k === "in" || v.k === "str") return true
	if (v.k === "var") return false
	return v.a.every(pure)
}

function visitValues(list: Stmt[], fn: (v: V) => V): Stmt[] {
	const sub = (v: V | string) => (typeof v === "string" ? v : fn(v))
	return list.map((s): Stmt => {
		switch (s.k) {
			case "call":
				return { ...s, args: s.args.map(sub) }
			case "let":
			case "set":
				return { ...s, v: fn(s.v) }
			case "if":
				return { k: "if", c: fn(s.c), t: visitValues(s.t, fn), f: visitValues(s.f, fn) }
			case "loop":
				return { k: "loop", body: visitValues(s.body, fn) }
			default:
				return s
		}
	})
}

/** Hoist parameter expressions that occur more than once into `const`s at the start. */
export function cse(list: Stmt[], prefix: string): Stmt[] {
	const { consts, lists } = cseMulti([list], prefix)
	return [...consts, ...lists[0]]
}

/** CSE over several statement lists (e.g. all anchors of a shape) with shared constants. */
export function cseMulti(input: Stmt[][], prefix: string): { consts: Stmt[]; lists: Stmt[][] } {
	const count = new Map<string, number>()
	const count1 = (v: V): V => {
		if (isNum(v) || v.k !== "op") return v
		v.a.forEach(count1)
		if (pure(v)) count.set(key(v), (count.get(key(v)) ?? 0) + 1)
		return v
	}
	for (const list of input) visitValues(list, count1)
	const names = new Map<string, string>()
	const consts: Stmt[] = []
	const replace = (v: V): V => {
		if (isNum(v) || v.k !== "op") return v
		const k = key(v)
		const existing = names.get(k)
		if (existing) return { k: "var", name: existing }
		const inner: Expr = { k: "op", op: v.op, a: v.a.map(replace) }
		if ((count.get(k) ?? 0) > 1) {
			const name = `${prefix}${names.size}`
			names.set(k, name)
			consts.push({ k: "let", name, v: inner, const: true })
			return { k: "var", name }
		}
		return inner
	}
	const lists = input.map((list) => visitValues(list, replace))
	return { consts, lists }
}

// ------------------------------------------------------------------------------------------ //
// Simplification of the executor's variables: joins leave chains like `const j_1 = a21`,
// `let j_5 = 0; if (c) { j_5 = A } else { j_5 = B }` and values that are never read (an anchor
// computes the center anchor too).

/** Names a value reads. */
function reads(v: V | string, out = new Set<string>()): Set<string> {
	usedInValue(v, out)
	return out
}

/** Names the statements assign with `set` (at any depth). */
function assigned(list: Stmt[], out = new Set<string>()): Set<string> {
	for (const s of list) {
		if (s.k === "set") out.add(s.name)
		else if (s.k === "if") {
			assigned(s.t, out)
			assigned(s.f, out)
		} else if (s.k === "loop") assigned(s.body, out)
	}
	return out
}

/** Whether a statement mentions the name (reads or assigns it). */
function mentions(s: Stmt, name: string): boolean {
	return used([s]).has(name) || assigned([s]).has(name) || ((s.k === "let" || s.k === "query") && s.name === name)
}

function substitute(list: Stmt[], name: string, by: V): Stmt[] {
	const sub = (v: V): V => {
		if (isNum(v)) return v
		if (v.k === "var" && v.name === name) return by
		if (v.k !== "op") return v
		return op(v.op, ...v.a.map(sub))
	}
	return visitValues(list, sub)
}

/** One pass of copy propagation, if-to-ternary and let/set merging over a list (recursively). */
function simplifyList(list: Stmt[]): Stmt[] {
	let out: Stmt[] = []
	for (let i = 0; i < list.length; i++) {
		let s = list[i]
		if (s.k === "if") s = { k: "if", c: s.c, t: simplifyList(s.t), f: simplifyList(s.f) }
		else if (s.k === "loop") s = { k: "loop", body: simplifyList(s.body) }
		// const x = <constant, input or variable>: use the value directly. A variable only if
		// nothing after this point assigns it (a loop body would assign it again)
		if (s.k === "let") {
			const rest = list.slice(i + 1)
			const later = assigned(rest)
			const v = s.v
			const simple = isNum(v) || v.k === "in" || v.k === "str" || (v.k === "var" && !later.has(v.name))
			if (simple && !later.has(s.name)) {
				list = [...list.slice(0, i + 1), ...substitute(rest, s.name, v)]
				continue
			}
		}
		// if (c) { x = A; y = B } else { x = C }: x = c ? A : C, y = c ? B : y
		if (s.k === "if" && [...s.t, ...s.f].every((x) => x.k === "set")) {
			const names = assigned([s])
			const t = new Map(s.t.map((x) => [(x as { name: string }).name, (x as { v: V }).v]))
			const f = new Map(s.f.map((x) => [(x as { name: string }).name, (x as { v: V }).v]))
			const free = [s.c, ...t.values(), ...f.values()].every((v) => ![...reads(v)].some((n) => names.has(n)))
			if (free && t.size === s.t.length && f.size === s.f.length) {
				for (const n of names) {
					const self: V = { k: "var", name: n }
					out.push({ k: "set", name: n, v: op("?:", s.c, t.get(n) ?? self, f.get(n) ?? self) })
				}
				continue
			}
		}
		if (s.k === "if" && !s.t.length && !s.f.length) continue
		out.push(s)
	}
	// let x = 0 … x = v (nothing in between mentions x): let x = v
	for (let i = 0; i < out.length; i++) {
		const s = out[i]
		if (s.k !== "let") continue
		let j = i + 1
		while (j < out.length && !mentions(out[j], s.name)) j++
		const n = out[j]
		if (n?.k === "set" && n.name === s.name && !reads(n.v).has(s.name)) {
			out[i] = { k: "let", name: s.name, v: n.v, const: !assigned(out.slice(j + 1)).has(s.name) || undefined }
			out = [...out.slice(0, j), ...out.slice(j + 1)]
			i--
		}
	}
	return out
}

/** Names that the statements read (not those they only assign). */
function readsIn(list: Stmt[], out = new Set<string>()): Set<string> {
	for (const s of list) {
		if (s.k === "call") s.args.forEach((a) => usedInValue(a, out))
		else if (s.k === "let") usedInValue(s.v, out)
		// `x = c ? A : x` reading x itself does not keep x alive
		else if (s.k === "set") for (const n of reads(s.v)) n !== s.name && out.add(n)
		else if (s.k === "if") {
			usedInValue(s.c, out)
			readsIn(s.t, out)
			readsIn(s.f, out)
		} else if (s.k === "loop") readsIn(s.body, out)
	}
	return out
}

/** Remove variables that are never read (and their assignments). */
function deadCode(list: Stmt[]): Stmt[] {
	const live = readsIn(list)
	const walk = (l: Stmt[]): Stmt[] =>
		l.flatMap((s): Stmt[] => {
			if ((s.k === "let" || s.k === "set" || s.k === "query") && !live.has(s.name)) return []
			if (s.k === "if") return [{ k: "if", c: s.c, t: walk(s.t), f: walk(s.f) }]
			if (s.k === "loop") return [{ k: "loop", body: walk(s.body) }]
			return [s]
		})
	return walk(list)
}

/** Simplify until nothing changes. */
export function simplify(list: Stmt[]): Stmt[] {
	for (let i = 0; i < 20; i++) {
		const next = deadCode(simplifyList(list))
		if (key(next) === key(list)) return next
		list = next
	}
	return list
}

export function optimize(list: Stmt[], prefix = "c"): Stmt[] {
	return cse(mergeTails(simplify(list)), prefix)
}
