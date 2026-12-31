/**
 * Small, DOM-free readers for the style syntax the Designer writes into its CircuiTikZ export
 * (colours, `\textcolor`, escaped text, dimensions, dash patterns). The transformer uses them to
 * turn that export back into save objects; they have no other dependencies, so the Node test
 * harness can check them directly.
 */

/** The xcolor base colours, as `rgb(r,g,b)`. */
const XCOLOR_BASE: Record<string, [number, number, number]> = {
	black: [0, 0, 0],
	white: [255, 255, 255],
	red: [255, 0, 0],
	green: [0, 255, 0],
	blue: [0, 0, 255],
	cyan: [0, 255, 255],
	magenta: [255, 0, 255],
	yellow: [255, 255, 0],
	gray: [128, 128, 128],
	darkgray: [64, 64, 64],
	lightgray: [191, 191, 191],
	brown: [191, 128, 64],
	lime: [191, 255, 0],
	olive: [128, 128, 0],
	orange: [255, 128, 0],
	pink: [255, 191, 191],
	purple: [191, 0, 64],
	teal: [0, 128, 128],
	violet: [128, 0, 128],
}

/** Remove one pair of surrounding braces, if the whole string is wrapped in them. */
export function stripBraces(s: string): string {
	const t = s.trim()
	if (!t.startsWith("{") || !t.endsWith("}")) return t
	let depth = 0
	for (let i = 0; i < t.length; i++) {
		if (t[i] === "{") depth++
		else if (t[i] === "}" && --depth === 0 && i < t.length - 1) return t
	}
	return t.slice(1, -1).trim()
}

/**
 * A TikZ colour as CSS `rgb(r,g,b)`: the Designer's `{rgb,255:red,R;green,G;blue,B}` form,
 * `rgb:red,R;...`, the xcolor base names and their mixes (`red!50`, `blue!30!black`).
 * Undefined for anything else.
 */
export function tikzColorToCss(value: string | undefined): string | undefined {
	if (!value) return undefined
	const v = stripBraces(value).replace(/\s+/g, "")
	const m = /^rgb(?:,255)?:red,(\d+(?:\.\d+)?);green,(\d+(?:\.\d+)?);blue,(\d+(?:\.\d+)?)$/i.exec(v)
	if (m) return `rgb(${Math.round(+m[1])},${Math.round(+m[2])},${Math.round(+m[3])})`
	const mixed = mixColor(v.toLowerCase())
	if (mixed) return `rgb(${mixed.map(Math.round).join(",")})`
	return undefined
}

/** xcolor mixes: `red`, `red!50` (with white), `red!30!black`, `red!30!blue!50`. */
function mixColor(expr: string): [number, number, number] | undefined {
	const parts = expr.split("!")
	let color = XCOLOR_BASE[parts[0]]
	if (!color) return undefined
	for (let i = 1; i < parts.length; i += 2) {
		const pct = /^[\d.]+$/.test(parts[i]) ? Number(parts[i]) : NaN
		const other = XCOLOR_BASE[parts[i + 1] ?? "white"]
		if (!Number.isFinite(pct) || pct < 0 || pct > 100 || !other) return undefined
		const t = pct / 100
		color = [0, 1, 2].map((k) => color[k] * t + other[k] * (1 - t)) as [number, number, number]
	}
	return color
}

/** `rgb(r,g,b)` as `#rrggbb`, the form the Designer saves label and text colours in. */
export function cssToHex(css: string): string {
	const m = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(css)
	if (!m) return css
	return "#" + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, "0")).join("")
}

/** Read one `{...}` group starting at `start` (which must be `{`). Returns its body and the index after it. */
function readGroup(s: string, start: number): { body: string; end: number } | undefined {
	if (s[start] !== "{") return undefined
	let depth = 0
	for (let i = start; i < s.length; i++) {
		if (s[i] === "\\") {
			i++
			continue
		}
		if (s[i] === "{") depth++
		else if (s[i] === "}" && --depth === 0) return { body: s.slice(start + 1, i), end: i + 1 }
	}
	return undefined
}

/**
 * Split `\textcolor{c}{body}` (the whole string) into its colour and body. Without a colour
 * wrapper the string comes back unchanged as the body.
 */
export function splitTextColor(content: string): { color?: string; body: string } {
	const t = content.trim()
	const prefix = "\\textcolor"
	if (!t.startsWith(prefix)) return { body: content }
	let i = prefix.length
	while (t[i] === " ") i++
	const color = readGroup(t, i)
	if (!color) return { body: content }
	i = color.end
	while (t[i] === " ") i++
	const body = readGroup(t, i)
	if (!body || body.end !== t.length) return { body: content }
	return { color: tikzColorToCss(color.body), body: body.body }
}

/** `$math$` (the whole string, once) without its dollars; undefined if it isn't a single math run. */
export function mathContent(s: string): string | undefined {
	const t = s.trim()
	if (t.length < 2 || !t.startsWith("$") || !t.endsWith("$")) return undefined
	const inner = t.slice(1, -1)
	// `$a$ and $b$` is text with two math runs, not one formula.
	for (let i = 0; i < inner.length; i++) {
		if (inner[i] === "\\") i++
		else if (inner[i] === "$") return undefined
	}
	return inner.trim()
}

const UNESCAPES: [RegExp, string][] = [
	[/\\textasciitilde(\{\})?/g, "~"],
	[/\\textasciicircum(\{\})?/g, "^"],
	[/\\textbackslash(\{\})?/g, "\\"],
	[/\\([#$%&_{}])/g, "$1"],
]

/**
 * Undo the escaping the Designer applies to text boxes: `\\` is a line break, `\#`, `\$`, `\%`,
 * `\&`, `\_`, `\{`, `\}` and `\textasciitilde` style commands are the plain characters. `$math$`
 * runs stay as they are.
 */
export function unescapeTikzText(s: string): string {
	const lines = s.split(/\\\\/)
	return lines
		.map((line) => {
			let out = ""
			let i = 0
			while (i < line.length) {
				// Copy math runs verbatim.
				if (line[i] === "$" && line[i - 1] !== "\\") {
					let j = i + 1
					while (j < line.length && !(line[j] === "$" && line[j - 1] !== "\\")) j++
					out += line.slice(i, j + 1)
					i = j + 1
					continue
				}
				let j = i
				while (j < line.length && !(line[j] === "$" && line[j - 1] !== "\\")) j++
				let text = line.slice(i, j)
				for (const [re, rep] of UNESCAPES) text = text.replace(re, rep)
				out += text
				i = j
			}
			return out.trim()
		})
		.join("\n")
}

/** A TeX dimension such as `3.3pt`, `-0.59cm` or `2mm`. */
export function parseDimension(value: string | undefined): { value: number; unit: string } | undefined {
	if (!value) return undefined
	const m = /^\s*(-?\d*\.?\d+(?:e[+-]?\d+)?)\s*(pt|cm|mm|in|px|bp|em|ex)?\s*$/i.exec(stripBraces(value))
	if (!m) return undefined
	return { value: parseFloat(m[1]), unit: (m[2] ?? "pt").toLowerCase() }
}

const PER_INCH: Record<string, number> = { in: 1, cm: 2.54, mm: 25.4, pt: 72, bp: 72, px: 96 }

/** Convert a dimension into `unit` (`pt`, `cm`, `px`, ...); em/ex use a 10pt font. */
export function convertDimension(d: { value: number; unit: string }, unit: string): number {
	let v = d.value
	let from = d.unit
	if (from === "em") {
		v *= 10
		from = "pt"
	} else if (from === "ex") {
		v *= 4.3
		from = "pt"
	}
	return (v / (PER_INCH[from] ?? 72)) * (PER_INCH[unit] ?? 72)
}

/**
 * The on/off lengths of `dash pattern={on 3pt off 12pt ...}` as multiples of the line width,
 * e.g. `[1, 4]`. Undefined if the pattern can't be read.
 */
export function dashPatternRatios(value: string | undefined, lineWidthPt: number): number[] | undefined {
	if (!value || !(lineWidthPt > 0)) return undefined
	const parts = stripBraces(value).trim().split(/\s+/)
	if (parts.length < 2 || parts.length % 2 !== 0) return undefined
	const out: number[] = []
	for (let i = 0; i < parts.length; i += 2) {
		const kind = parts[i]
		const d = parseDimension(parts[i + 1])
		if ((kind !== "on" && kind !== "off") || !d) return undefined
		if ((i / 2) % 2 === 0 ? kind !== "on" : kind !== "off") return undefined
		out.push(convertDimension(d, "pt") / lineWidthPt)
	}
	return out
}
