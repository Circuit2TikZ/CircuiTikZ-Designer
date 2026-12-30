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
	const [, before, number, after] = /^(.*\\relax )(\d{2,})(\\space ?)$/.exec(text) ?? []
	const digits = Array.from(number ?? "", (digit) => table[before + digit + after])
	const ten = table[before + "10" + after]
	if (!ten || digits.some((digit) => !digit)) {
		return undefined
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
