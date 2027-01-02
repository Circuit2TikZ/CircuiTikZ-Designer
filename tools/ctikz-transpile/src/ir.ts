import { borderRect, inList } from "../../../src/scripts/ctikz/runtime.ts"

// Intermediate representation of the transpiler: symbolic values and the statements of the
// generated drawing code. Values are plain numbers when they are known at build time, else Expr.

export type V = number | Expr

export type Expr =
	// an option of the shape (or a runtime input such as the line width), read from `p.<name>`
	| { k: "in"; name: string }
	// a string constant (values of choice options, colors)
	| { k: "str"; v: string }
	// a local variable of the generated function (loop variables, runtime queries)
	| { k: "var"; name: string }
	| { k: "op"; op: Op; a: V[] }

export type Op =
	| "+"
	| "-"
	| "*"
	| "/"
	| "neg"
	| "mod"
	| "trunc"
	| "round"
	| "floor"
	| "ceil"
	| "abs"
	| "sqrt"
	| "pow"
	| "sin"
	| "cos"
	| "tan"
	| "asin"
	| "acos"
	| "atan"
	| "atan2"
	| "max"
	| "min"
	| "<"
	| ">"
	| "<="
	| ">="
	| "=="
	| "!="
	| "!"
	| "&&"
	| "||"
	| "?:"
	// \pgfpointborderrectangle (runtime.ts borderRect): x and y of the point, args dx, dy, xb, yb
	| "brx"
	| "bry"
	// text of a string option, split like TeX splits a value into undelimited macro arguments:
	// char(s, i) is character i ("" past the end), substr(s, i) the rest; num(s) its number
	| "char"
	| "substr"
	| "num"
	// CircuiTikZ's pin list membership (pgf/lists.ts): inlist(list, n), 1 or 0
	| "inlist"
	// pgfmath's height("…"): the height of a typeset text, from the runtime's text table
	| "textheight"
	// depend on the size of the node (runtime.ts): adjust(x, y), 1 / length of a transformed vector, and
	// linescale(determinant of the inner transformation), CircuiTikZ's factor for line widths
	| "adjust"
	| "linescale"
	// an option without a default whose name ends with a number, e.g. the label of a pin in a loop over the pins:
	// key(name, n) is its text, haskey(name, n) whether it is set
	| "key"
	| "haskey"

/** The inputs with the linear part a, b, c, d of the node's transformation (its rotation and mirroring). */
export const OUTER = ["outer a", "outer b", "outer c", "outer d"]

/** The input with the angle of the path (\pgf@circ@direction), in whole degrees: all shapes cut off the decimals. */
export const DIRECTION = "direction"

export const isNum = (v: V): v is number => typeof v === "number"

const DEG = Math.PI / 180

/** Evaluate an operation on numbers. The semantics follow pgfmath (angles in degrees). */
export function evalOp(op: Op, a: number[]): number {
	const [x, y, z] = a
	switch (op) {
		case "+":
			return x + y
		case "-":
			return x - y
		case "*":
			return x * y
		case "/":
			return x / y
		case "neg":
			return -x
		case "mod":
			return x % y // pgfmath: result has the sign of the dividend, like JS
		case "trunc":
			return Math.trunc(x)
		case "round":
			return Math.sign(x) * Math.round(Math.abs(x))
		case "floor":
			return Math.floor(x)
		case "ceil":
			return Math.ceil(x)
		case "abs":
			return Math.abs(x)
		case "sqrt":
			return Math.sqrt(x)
		case "pow":
			return Math.pow(x, y)
		case "sin":
			// exact at multiples of 90° (no 6e-17 terms in the generated code)
			return x % 90 === 0 ? [0, 1, 0, -1][(((x / 90) % 4) + 4) % 4] : Math.sin(x * DEG)
		case "cos":
			return x % 90 === 0 ? [1, 0, -1, 0][(((x / 90) % 4) + 4) % 4] : Math.cos(x * DEG)
		case "tan":
			return Math.tan(x * DEG)
		case "asin":
			return Math.asin(x) / DEG
		case "acos":
			return Math.acos(x) / DEG
		case "atan":
			return Math.atan(x) / DEG
		case "atan2":
			return Math.atan2(x, y) / DEG // pgfmath: atan2(y, x)
		case "max":
			return Math.max(...a)
		case "min":
			return Math.min(...a)
		case "<":
			return +(x < y)
		case ">":
			return +(x > y)
		case "<=":
			return +(x <= y)
		case ">=":
			return +(x >= y)
		case "==":
			return +(x === y)
		case "!=":
			return +(x !== y)
		case "!":
			return +!x
		case "&&":
			return +(x && y)
		case "||":
			return +(x || y)
		case "?:":
			return x ? y : z
		case "brx":
			return borderRect(x, y, z, a[3]).x
		case "bry":
			return borderRect(x, y, z, a[3]).y
		case "num":
			return x
		case "char":
		case "substr":
		case "textheight":
		case "adjust":
		case "linescale":
		case "key":
		case "haskey":
			throw new Error(`internal: ${op} on numbers is not a constant (see op)`)
		case "inlist":
			return +inList(String(x), y)
	}
}

type OpExpr = Extract<Expr, { k: "op" }>
const same = (a: V, b: V) => a === b || (!isNum(a) && !isNum(b) && JSON.stringify(a) === JSON.stringify(b))
/** v as an operation `o`, if it is one (not a type guard, so no narrowing to never) */
function asOp(v: V, o: Op): OpExpr | undefined {
	return !isNum(v) && v.k === "op" && v.op === o ? v : undefined
}

/** Build an operation; folds constants and drops neutral elements. */
export function op(o: Op, ...a: V[]): V {
	if (o === "char" || o === "substr" || o === "num") return textOp(o, a[0], a[1])
	if (["textheight", "adjust", "linescale", "key", "haskey"].includes(o)) return { k: "op", op: o, a }
	if (o === "inlist")
		return isConst(a[0]) && isNum(a[1]) ? +inList(String(constValue(a[0])), a[1]) : { k: "op", op: o, a }
	if (a.every(isNum)) return evalOp(o, a as number[])
	// equality of constants (strings or a string and a number)
	if ((o === "==" || o === "!=") && a.every(isConst)) {
		const eq = constValue(a[0]) === constValue(a[1])
		return (o === "==") === eq ? 1 : 0
	}
	const [x, y] = a
	switch (o) {
		case "+":
			if (x === 0) return y
			if (y === 0) return x
			if (isNum(y) && y < 0) return { k: "op", op: "-", a: [x, -y] }
			if (asOp(y, "neg")) return op("-", x, asOp(y, "neg")!.a[0])
			break
		case "-":
			if (y === 0) return x
			if (x === 0) return op("neg", y)
			if (asOp(y, "neg")) return op("+", x, asOp(y, "neg")!.a[0])
			break
		case "*":
			if (x === 0 || y === 0) return 0
			if (x === 1) return y
			if (y === 1) return x
			// constants go to the left and are combined: 0.5 * (0.6 * L) -> 0.3 * L
			if (isNum(y)) return op("*", y, x)
			if (isNum(x)) {
				const m = asOp(y, "*")
				if (m && isNum(m.a[0])) return op("*", x * m.a[0], m.a[1])
				const n = asOp(y, "neg")
				if (n) return op("*", -x, n.a[0])
				if (x === -1) return op("neg", y)
			}
			break
		case "/":
			if (y === 1) return x
			break
		case "neg":
			const n = asOp(x, "neg")
			if (n) return n.a[0]
			const m = asOp(x, "*")
			if (m && isNum(m.a[0])) return op("*", -m.a[0], m.a[1])
			const d = asOp(x, "-")
			if (d) return op("-", d.a[1], d.a[0])
			break
		case "?:": {
			if (isNum(x)) return x ? y : a[2]
			const z = a[2]
			if (same(y, z)) return y
			// c > a ? c : a is a maximum (an \ifdim join keeps the larger of two lengths)
			const c = !isNum(x) && x.k === "op" && ["<", "<=", ">", ">="].includes(x.op) ? x : undefined
			if (c && same(c.a[0], y) && same(c.a[1], z)) return op(c.op[0] === ">" ? "max" : "min", y, z)
			if (c && same(c.a[0], z) && same(c.a[1], y)) return op(c.op[0] === ">" ? "min" : "max", y, z)
			break
		}
	}
	return { k: "op", op: o, a }
}

/** The string operations: folded on constants; char(substr(s, i), j) is char(s, i + j). */
function textOp(o: "char" | "substr" | "num", x: V, i: V = 0): V {
	if (o === "num") {
		if (isConst(x)) return Number(constValue(x))
		return isText(x) ? { k: "op", op: "num", a: [x] } : x
	}
	if (isConst(x) && isNum(i)) {
		const t = String(constValue(x))
		return str(o === "char" ? t.charAt(i) : t.slice(i))
	}
	const r = asOp(x, "substr")
	if (r && isNum(r.a[1]) && isNum(i)) return op(o, r.a[0], r.a[1] + i)
	return { k: "op", op: o, a: [x, i] }
}

/** v is the text of a string operation (char, substr), not a number */
export const isText = (v: V): boolean => !isNum(v) && v.k === "op" && ["char", "substr", "key"].includes(v.op)
/** v as a number where TeX scans one: the text of a string operation is converted */
export const numeric = (v: V): V => (isText(v) ? op("num", v) : v)

export const input = (name: string): Expr => ({ k: "in", name })
export const str = (v: string): Expr => ({ k: "str", v })
export const isConst = (v: V): boolean => isNum(v) || v.k === "str"
const constValue = (v: V): number | string => (isNum(v) ? v : (v as { v: string }).v)
export const variable = (name: string): Expr => ({ k: "var", name })

// ---------------------------------------------------------------------------------------------

/** Statements of the generated code. Path and state operations are calls into the runtime. */
export type Stmt =
	| { k: "call"; fn: string; args: (V | string)[] }
	// `const name = <runtime query>` (the current point)
	| { k: "query"; name: string; fn: string; field?: string }
	| { k: "let"; name: string; v: V; const?: boolean } // a local variable (const: never reassigned)
	| { k: "set"; name: string; v: V }
	| { k: "if"; c: V; t: Stmt[]; f: Stmt[] }
	| { k: "loop"; body: Stmt[] }
	| { k: "break" }
	| { k: "continue" }

export function exprToString(v: V): string {
	if (isNum(v)) return String(v)
	if (v.k === "in") return `p[${JSON.stringify(v.name)}]`
	if (v.k === "str") return JSON.stringify(v.v)
	if (v.k === "var") return v.name
	return `${v.op}(${v.a.map(exprToString).join(", ")})`
}

/** State that keys set in a macro of CircuiTikZ instead of a value of their own, with the name of the parameter and its values */
export const MACRO_PARAMS: Record<string, { name: string; values: string[] }> = {
	// `seven seg/dot=none` only switches the space for the dot off
	"pgf@circ@sevenseg@dotstate": { name: "seven seg/dot state", values: ["empty", "off", "on"] },
}
