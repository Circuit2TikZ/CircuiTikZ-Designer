// Colors of the runtime (hand-written): the xcolor expressions that CircuiTikZ's options use.

export type Rgb = [number, number, number]

/** xcolor's base colors (cyan, magenta, yellow, olive as xcolor converts them to rgb) */
const NAMED: Record<string, Rgb> = {
	red: [1, 0, 0],
	green: [0, 1, 0],
	blue: [0, 0, 1],
	brown: [0.75, 0.5, 0.25],
	lime: [0.75, 1, 0],
	orange: [1, 0.5, 0],
	pink: [1, 0.75, 0.75],
	purple: [0.75, 0, 0.25],
	teal: [0, 0.5, 0.5],
	violet: [0.5, 0, 0.5],
	cyan: [0, 1, 1],
	magenta: [1, 0, 1],
	yellow: [1, 1, 0],
	olive: [0.5, 0.5, 0],
	black: [0, 0, 0],
	darkgray: [0.25, 0.25, 0.25],
	gray: [0.5, 0.5, 0.5],
	lightgray: [0.75, 0.75, 0.75],
	white: [1, 1, 1],
}

function single(c: string, current: Rgb): Rgb {
	if (c === ".") return current
	if (c === "initial" || c === "document") return NAMED.black
	const named = NAMED[c]
	if (named) return named
	const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
	if (hex) return hex.slice(1).map((x) => parseInt(x, 16) / 255) as Rgb
	const rgb = /^rgb\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*\)$/.exec(c)
	if (rgb) return rgb.slice(1).map((x) => Number(x) / 255) as Rgb
	// xcolor's form, which the app exports: `rgb,255:red,R;green,G;blue,B`
	const xcolor =
		/^\{?\s*rgb\s*,\s*255\s*:\s*red\s*,\s*([\d.]+)\s*;\s*green\s*,\s*([\d.]+)\s*;\s*blue\s*,\s*([\d.]+)\s*\}?$/.exec(
			c
		)
	if (xcolor) return xcolor.slice(1).map((x) => Number(x) / 255) as Rgb
	throw new Error(`unknown color ${c}`)
}

/** A color as rgb in 0…1: a CSS color, or an xcolor expression `a!40!b!20!c` (`a!40` mixes with white). */
export function toRgb(color: string, current: Rgb): Rgb {
	const parts = color.trim().split("!")
	let out = single(parts[0].trim(), current)
	for (let i = 1; i < parts.length; i += 2) {
		const t = Number(parts[i]) / 100
		const other = single((parts[i + 1] ?? "white").trim(), current)
		out = out.map((v, k) => t * v + (1 - t) * other[k]) as Rgb
	}
	return out
}

/** An xcolor expression as `#rrggbb`, black for `.`. Undefined if it has an unknown color, e.g. one of the document. */
export function toHex(color: string): string | undefined {
	try {
		const parts = toRgb(color, NAMED.black).map((x) => Math.round(x * 255))
		return parts.some(Number.isNaN) ? undefined : "#" + parts.map((x) => x.toString(16).padStart(2, "0")).join("")
	} catch {
		return undefined
	}
}

/** `#rrggbb` as xcolor writes it, without the braces that it needs as the value of an option */
export function toXcolor(hex: string): string {
	const [r, g, b] = single(hex, NAMED.black).map((x) => Math.round(x * 255))
	return `rgb,255:red,${r};green,${g};blue,${b}`
}
