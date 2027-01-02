import type { Op, PathOp, TextMetrics, TextOp } from "./runtime.ts"

/** A text typeset with LaTeX: the size of its box in pt and its outlines. */
export interface TypesetText extends TextMetrics {
	/** SVG path data (M, L, C, Q, Z; absolute) in pt with y down; the origin is the start of the baseline */
	path: string
}

/**
 * A text of the table. Numbers with several digits (of the pins of a chip) are composed from the digits, which have the
 * same width and no kerning.
 */
export function findText(table: Record<string, TypesetText>, text: string): TypesetText | undefined {
	if (Object.hasOwn(table, text)) {
		return table[text]
	}
	// "\ctikztextnot {Q}" is how TeX writes it, "\ctikztextnot{Q}" how a user does
	const spaced = text.replace(/(\\[a-zA-Z]+)\{/g, "$1 {")
	if (Object.hasOwn(table, spaced)) {
		return table[spaced]
	}
	const [, before, number, after] = /^(.*\\relax )(\d{2,})(\\space ?)$/.exec(text) ?? []
	const digits = Array.from(number ?? "", (digit) => table[before + digit + after])
	const ten = table[before + "10" + after]
	if (!ten || digits.some((digit) => !digit)) {
		return freeText(text)
	}
	const width = ten.w - table[before + "1" + after].w
	const shift = (path: string, by: number) =>
		path.replace(/([-\d.]+) ([-\d.]+)/g, (_, x: string, y: string) => `${Number(x) + by} ${y}`)
	return {
		...digits[0],
		w: digits[0].w + (digits.length - 1) * width,
		path: digits.map((digit, i) => shift(digit.path, i * width)).join(""),
	}
}

/** Typesets LaTeX text without font commands. The size is that of the font in pt. */
export type Typesetter = (text: string, fontSize: number) => TypesetText | undefined

let typesetter: Typesetter | undefined
const freeTexts = new Map<string, TypesetText | undefined>()

/** Sets what draws the texts that aren't in the table, i.e. those of the user. Without it, they can't be drawn. */
export function setTypesetter(newTypesetter: Typesetter | undefined) {
	typesetter = newTypesetter
	freeTexts.clear()
}

/** Size, \quad (1em) and space of the fonts which LaTeX uses for these commands in a 10pt document, in pt */
const FONTS: Record<string, [size: number, em: number, space: number]> = {
	tiny: [5, 6.80565, 2.36115],
	scriptsize: [7, 7.97224, 2.65744],
	footnotesize: [8, 8.50006, 2.83337],
	small: [9, 9.24994, 3.08331],
	normalsize: [10, 10.00002, 3.33333],
	large: [12, 11.74988, 3.91663],
}
const STRUT = /\\vrule width 0pt height 1em depth 0\.4em\\relax ?/

/** A text as CircuiTikZ puts it together for the labels of pins, e.g. `\small \space <text><strut>\space ` */
function freeText(text: string): TypesetText | undefined {
	if (!typesetter) {
		return undefined
	}
	if (!freeTexts.has(text)) {
		if (freeTexts.size > 1000) {
			freeTexts.clear()
		}
		freeTexts.set(text, composeText(text, typesetter))
	}
	return freeTexts.get(text)
}

function composeText(text: string, typeset: Typesetter): TypesetText | undefined {
	const [, command = "normalsize", rest] =
		/^(?:\\(tiny|scriptsize|footnotesize|small|normalsize|large)(?![a-zA-Z]) ?)?(.*)$/s.exec(text)!
	const [size, em, space] = FONTS[command]
	const strut = STRUT.test(rest)
	const [, before, content, after] = /^((?:\\space ?)*)(.*?)((?:\\space ?)*)$/s.exec(rest.replace(STRUT, ""))!
	const count = (spaces: string) => spaces.split("\\space").length - 1
	const inner = typeset(content.trim(), size)
	return (
		inner && {
			w: inner.w + (count(before) + count(after)) * space,
			h: strut ? Math.max(inner.h, em) : inner.h,
			d: strut ? Math.max(inner.d, 0.4 * em) : inner.d,
			path: transformPath(inner.path, [1, 0, 0, 1, count(before) * space, 0]),
		}
	)
}

/**
 * Transforms SVG path data (absolute commands, without arcs) and writes it like the paths of {@link TypesetText}, i.e.
 * only with M, L, C, Q and Z.
 *
 * @param matrix an SVG matrix [a, b, c, d, e, f]
 */
export function transformPath(path: string, [a, b, c, d, e, f]: number[]): string {
	const round = (n: number) => String(Math.round(n * 1000) / 1000 || 0)
	const write = (command: string, points: number[][]) =>
		command + points.map(([x, y]) => `${round(a * x + c * y + e)} ${round(b * x + d * y + f)}`).join(" ")
	let out = ""
	let [last, start, control] = [
		[0, 0],
		[0, 0],
		[0, 0],
	]
	let previous = ""
	for (const [, command, args] of path.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
		if (command === "Z" || command === "z") {
			out += "Z"
			last = start
			previous = "Z"
			continue
		}
		const size = { M: 2, L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6 }[command]
		if (!size) {
			throw new Error(`path command ${command}`)
		}
		const numbers = (args.match(/[-+]?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number)
		for (let i = 0; i + size <= numbers.length; i += size) {
			const p = numbers.slice(i, i + size)
			let points = Array.from({ length: size / 2 }, (_, j) => [p[2 * j], p[2 * j + 1]])
			let written = command
			if (command === "H" || command === "V") {
				points = [command === "H" ? [p[0], last[1]] : [last[0], p[0]]]
				written = "L"
			} else if (command === "T") {
				// the control point is mirrored
				const smooth = previous === "Q" || previous === "T"
				points.unshift(smooth ? [2 * last[0] - control[0], 2 * last[1] - control[1]] : last)
				written = "Q"
			} else if (command === "M" && i > 0) {
				written = "L"
			}
			out += write(written, points)
			control = points[0]
			last = points[points.length - 1]
			if (written === "M") {
				start = last
			}
			previous = command
		}
	}
	return out
}

/**
 * The transformation of a text's outlines, as an SVG matrix [a, b, c, d, e, f] in pt with y down: the operation's
 * transformation (y up) after the shift for the alignment, like \pgftext (\pgf@halign…, \pgf@valign…).
 */
export function textMatrix(op: TextOp, size: TextMetrics): number[] {
	const x =
		op.h === "left" ? 0
		: op.h === "right" ? -size.w
		: -size.w / 2
	const y =
		op.v === "base" ? 0
		: op.v === "top" ? -size.h
		: op.v === "bottom" ? size.d
		: (size.d - size.h) / 2
	const [a, b, c, d, tx, ty] = op.m
	return [a, -b, -c, d, a * x + c * y + tx, -(b * x + d * y + ty)]
}

/**
 * Replaces the texts by their outlines, as filled paths. Returns the LaTeX code of a text which the table doesn't have
 * instead, if there is one.
 */
export function outlineTexts(ops: Op[], table: Record<string, TypesetText>): PathOp[] | string {
	const out: PathOp[] = []
	// clips refer to operations by their index
	const indices: number[] = []
	for (const op of ops) {
		const clip = "clip" in op ? op.clip.map((i) => indices[i]) : []
		if (op.op === "text") {
			const text = findText(table, op.text)
			if (!text) {
				return op.text
			}
			out.push(...outlines(text.path, textMatrix(op, text)))
			out.push({
				op: "use",
				mode: "fill",
				lw: 0,
				cap: "butt",
				join: "miter",
				stroke: op.fill,
				strokeOpacity: 1,
				fill: op.fill,
				fillOpacity: op.fillOpacity,
				dash: [],
				dashPhase: 0,
				miter: 10,
				evenodd: false,
				clip,
			})
		} else {
			out.push(op.op === "use" ? { ...op, clip } : op)
		}
		indices.push(out.length - 1)
	}
	return out
}

/** Path data of the text table as operations (pt, y up) */
function outlines(path: string, [a, b, c, d, e, f]: number[]): PathOp[] {
	const out: PathOp[] = []
	let last: [number, number] = [0, 0]
	for (const [, command, args] of path.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
		if (command === "Z") {
			out.push({ op: "Z" })
			continue
		}
		const p = args.trim().split(" ").map(Number)
		if (command === "Q") {
			// as a cubic curve
			const [qx, qy, x, y] = p
			p.unshift(last[0] + (2 / 3) * (qx - last[0]), last[1] + (2 / 3) * (qy - last[1]))
			p.splice(2, 2, x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y))
		}
		last = [p[p.length - 2], p[p.length - 1]]
		const points: number[] = []
		for (let i = 0; i < p.length; i += 2) {
			points.push(a * p[i] + c * p[i + 1] + e, -(b * p[i] + d * p[i + 1] + f))
		}
		out.push({ op: command === "Q" ? "C" : (command as "M" | "L" | "C"), p: points })
	}
	return out
}
