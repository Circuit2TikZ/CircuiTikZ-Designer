import type { V } from "../ir.ts"

// TeX tokens. Besides control sequences and characters, two kinds exist only in the transpiler:
// `sym` carries a symbolic value (an option of the shape) through expansion, and `mark` is an
// internal marker that runs a callback when the main loop executes it.

export type Tok = CsTok | CharTok | SymTok | MarkTok | ParamTok

export interface CsTok {
	k: "cs"
	name: string
	/** active character (catcode 13); `name` is the character itself */
	active?: boolean
	/** set by \noexpand: the token is not expanded and acts as \relax when executed */
	noexp?: boolean
}

export interface CharTok {
	k: "ch"
	c: string
	cat: number
}

/** A symbolic number. In a dimension context it is a factor, like the digits it stands for. */
export interface SymTok {
	k: "sym"
	v: V
}

export interface MarkTok {
	k: "mark"
	run: () => void
	label: string
}

/** `#n` inside a macro body (n = 1..9). */
export interface ParamTok {
	k: "param"
	n: number
}

export const CAT = {
	escape: 0,
	bgroup: 1,
	egroup: 2,
	math: 3,
	align: 4,
	eol: 5,
	param: 6,
	sup: 7,
	sub: 8,
	ignored: 9,
	space: 10,
	letter: 11,
	other: 12,
	active: 13,
	comment: 14,
	invalid: 15,
} as const

export const cs = (name: string): CsTok => ({ k: "cs", name })
export const ch = (c: string, cat: number = CAT.other): CharTok => ({ k: "ch", c, cat })
export const SPACE: CharTok = { k: "ch", c: " ", cat: CAT.space }

export function isBgroup(t: Tok | undefined): boolean {
	return t !== undefined && t.k === "ch" && t.cat === CAT.bgroup
}
export function isEgroup(t: Tok | undefined): boolean {
	return t !== undefined && t.k === "ch" && t.cat === CAT.egroup
}
export function isSpace(t: Tok | undefined): boolean {
	return t !== undefined && t.k === "ch" && t.cat === CAT.space
}

/** Tokens compare like TeX compares them in delimiter matching and \ifx on macro bodies. */
export function tokEq(a: Tok, b: Tok): boolean {
	if (a.k !== b.k) return false
	switch (a.k) {
		case "cs":
			return a.name === (b as CsTok).name && !!a.active === !!(b as CsTok).active
		case "ch":
			return a.c === (b as CharTok).c && a.cat === (b as CharTok).cat
		case "sym":
			return a.v === (b as SymTok).v
		case "param":
			return a.n === (b as ParamTok).n
		case "mark":
			return a === b
	}
}

export function toksEq(a: Tok[], b: Tok[]): boolean {
	return a.length === b.length && a.every((t, i) => tokEq(t, b[i]))
}

/** Characters as `other` tokens (spaces as spaces), like \string and \the produce them. */
export function strToks(s: string): Tok[] {
	return [...s].map((c) => (c === " " ? SPACE : ch(c)))
}

export function tokToString(t: Tok): string {
	switch (t.k) {
		case "cs":
			return t.active ? t.name : `\\${t.name}${/^[A-Za-z@]+$/.test(t.name) ? " " : ""}`
		case "ch":
			return t.c
		case "sym":
			return "‹sym›"
		case "param":
			return `#${t.n}`
		case "mark":
			return `‹${t.label}›`
	}
}

export function toksToString(ts: Tok[]): string {
	return ts.map(tokToString).join("")
}
