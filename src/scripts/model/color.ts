// Colors as they are saved: "#c50f3c" or "rgb(197,15,60)". null stands for the default color.

import { readNumber } from "./feature.ts"

export type Color = string | null

// The theme colors, see :root in styles.scss. The SVG export replaces these strings with the colors of the export mode.
export const defaultStroke = "var(--default-stroke-color)"
export const defaultFill = "var(--default-background-color)"

const HEX = /^#([a-f0-9]{3}|[a-f0-9]{6})$/i
const PART = String.raw`(\d+(?:\.\d+)?%?|\.\d+%?)`
const RGB = new RegExp(String.raw`^rgb\(\s*${PART}[\s,]+${PART}[\s,]+${PART}\s*\)$`)

/** Red, green and blue from 0 to 255. Throws an error if the text isn't a color. */
function parts(color: string): number[] {
	const hex = HEX.exec(color)?.[1]
	if (hex) {
		const digits = hex.length === 3 ? [...hex].map((digit) => digit + digit) : (hex.match(/../g) ?? [])
		return digits.map((pair) => parseInt(pair, 16))
	}
	const rgb = RGB.exec(color)?.slice(1)
	if (!rgb) {
		throw new Error(`"${color}" isn't a color`)
	}
	return rgb.map((text) => (text.endsWith("%") ? (parseFloat(text) * 255) / 100 : Number(text)))
}

const limited = (color: string) => parts(color).map((part) => Math.max(0, Math.min(Math.round(part), 255)))

export const isColor = (color: string): boolean => HEX.test(color) || RGB.test(color)

export const hexColor = (color: string): string =>
	"#" +
	limited(color)
		.map((part) => part.toString(16).padStart(2, "0"))
		.join("")

export const rgbColor = (color: string): string => `rgb(${limited(color).join(",")})`

/** For TikZ code, e.g. `{rgb,255:red,197;green,15;blue,60}` */
export function tikzColor(color: string): string {
	const [red, green, blue] = parts(color).map((part) => part.toFixed(0))
	return `{rgb,255:red,${red};green,${green};blue,${blue}}`
}

/** A color that is kept as it was saved */
export function readColor(color: unknown): Color {
	if (!color || color === "default") {
		return null
	}
	// throws an error if it isn't a color
	hexColor(String(color))
	return String(color)
}

/** For the panel, without rounding errors like 56.99999999999999 */
export const percentOf = (opacity: number): number => Math.round(opacity * 1e8) / 1e6

export const readOpacity = (opacity: unknown, name: string): number =>
	opacity === undefined || opacity === null ? 1 : readNumber(opacity, name)
