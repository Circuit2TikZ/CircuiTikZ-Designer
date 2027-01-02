import { type Color, hexColor } from "../color.ts"
import { DIRECTIONS } from "../directions.ts"
import { compact, type Feature, readChoice, readLength, readObject, readText } from "../feature.ts"
import { DEFAULT_FONT_SIZE, fontSizeEntries } from "../fontSizes.ts"
import { splitMath } from "../mathInText.ts"
import { header, MAX_LENGTH, type Row } from "../rows.ts"
import { coloredTikz, type TikzNodeCommand } from "../tikz.ts"
import {
	add,
	formatLength,
	inUnit,
	isSameLength,
	type Length,
	length,
	plus,
	rotated,
	roundTikz,
	scaled,
	stretched,
	times,
	valueLike,
	type Vector,
} from "../values.ts"

/** The text inside of a rectangle */
export interface Text {
	/** With line breaks, and formulas in $ signs. The rectangle has no text if it is empty. */
	readonly text: string
	readonly align: "left" | "center" | "right" | "justify"
	readonly justify: "start" | "center" | "end"
	/** A size command of LaTeX without the backslash */
	readonly fontSize: string
	/** Between the outline and the text */
	readonly innerSep: Length
	readonly color: Color
	/** Whether an empty text shows a placeholder on the canvas */
	readonly placeholder: boolean
	/** On the canvas: LaTeX decides itself */
	readonly hyphenation: boolean
}

export interface WithText {
	readonly text: Text
}

export const DEFAULT_INNER_SEP = length(5, "pt")

const ALIGN = [
	{ key: "left", name: "format_align_left" },
	{ key: "center", name: "format_align_center" },
	{ key: "right", name: "format_align_right" },
	{ key: "justify", name: "format_align_justify" },
] as const
const JUSTIFY = [
	{ key: "start", name: "vertical_align_top" },
	{ key: "center", name: "vertical_align_center" },
	{ key: "end", name: "vertical_align_bottom" },
] as const

export const rectangleText: Feature<WithText> = {
	fields: ["text"],
	read(saved) {
		const read = readObject(saved.text, "text")
		return {
			text: {
				text: read?.text === undefined || read.text === null ? "" : readText(read.text, "text.text"),
				align: ALIGN.find(({ key }) => key === read?.align)?.key ?? "left",
				justify: JUSTIFY.find(({ key }) => key === read?.justify)?.key ?? "start",
				fontSize:
					read?.fontSize ? readChoice(read.fontSize, fontSizeEntries, "text.fontSize") : DEFAULT_FONT_SIZE,
				innerSep: read?.innerSep ? readLength(read.innerSep, "text.innerSep") : DEFAULT_INNER_SEP,
				color: read?.color ? hexColor(String(read.color)) : null,
				placeholder: Boolean(read?.showPlaceholderText),
				hyphenation: Boolean(read?.useHyphenation),
			},
		}
	},
	write({ text: { text, align, justify, fontSize, innerSep, color, placeholder, hyphenation } }) {
		if (text === "" && !placeholder) {
			return {}
		}
		const style = {
			align: align === "left" ? undefined : align,
			justify: justify === "start" ? undefined : justify,
			fontSize: fontSize === DEFAULT_FONT_SIZE ? undefined : fontSize,
			innerSep: isSameLength(innerSep, DEFAULT_INNER_SEP) ? undefined : formatLength(innerSep),
			color: color ?? undefined,
		}
		return {
			text: compact({
				text,
				...(text !== "" && style),
				showPlaceholderText: placeholder || undefined,
				useHyphenation: hyphenation || undefined,
			}),
		}
	},
}

/** What is shown on the canvas */
export const shownText = ({ text: { text, placeholder } }: WithText): string =>
	text || (placeholder ? "text component" : "")

const ESCAPED: Record<string, string> = {
	"#": "\\#",
	"$": "\\$",
	"%": "\\%",
	"&": "\\&",
	"_": "\\_",
	"{": "\\{",
	"}": "\\}",
	"~": "\\textasciitilde",
	"^": "\\textasciicircum",
	"\\": "\\textbackslash",
}

const escapedLine = (line: string): string =>
	splitMath(line.trim())
		.map(({ text, type }) =>
			type === "inline" ? `$${text}$` : text.replace(/[#%$&_{}~^\\]/g, (character) => ESCAPED[character])
		)
		.join(" ")

/**
 * The node with the text. It is a node of its own, since the anchor of the one of the rectangle is its middle.
 *
 * @param box the rectangle in px
 * @param outline the width of its outline
 */
export function textTikz(
	{ text: { text, align, justify, fontSize, innerSep, color } }: WithText,
	box: { position: Vector; size: Vector; rotation: number },
	outline: Length
): TikzNodeCommand[] {
	if (text === "") {
		return []
	}
	// justified text starts at the left
	const x = { left: -1, center: 0, right: 1, justify: -1 }[align]
	const y = { start: -1, center: 0, end: 1 }[justify]
	const anchor = DIRECTIONS.find(({ direction }) => direction.x === x && direction.y === y)!

	const sep = plus(innerSep, outline)
	const width = plus(length(box.size.x, "px"), times(sep, -2))
	return [
		{
			options: [
				`anchor=${anchor.name}`,
				`align=${align}`,
				`text width=${roundTikz(inUnit(width, "cm"))}cm`,
				`inner sep=${formatLength(sep)}`,
				// as an option: a size command in the text keeps the line spacing of the text around the picture
				...(fontSize !== DEFAULT_FONT_SIZE ? [`font=\\${fontSize}`] : []),
				...(box.rotation !== 0 ? [`rotate=${box.rotation}`] : []),
			],
			position: add(box.position, rotated(stretched({ x, y }, scaled(box.size, 0.5)), box.rotation)),
			content: coloredTikz(text.split("\n").map(escapedLine).join("\\\\"), color),
			additionalNodes: [],
		},
	]
}

export function textRows({ text }: WithText): Row<WithText>[] {
	const change = (values: Partial<Text>) => ({ text: { ...text, ...values } })
	return [
		header("text", "Text", "text:header"),
		{
			type: "textArea",
			id: "text:area",
			category: "text",
			label: "Text",
			value: text.text,
			set: (value) => change({ text: value }),
		},
		{
			type: "switch",
			id: "text:placeholder",
			category: "text",
			label: "Placeholder",
			value: text.placeholder,
			set: (on) => change({ placeholder: on === true }),
		},
		{
			type: "switch",
			id: "text:hyphenation",
			category: "text",
			label: "Hyphenation",
			value: text.hyphenation,
			standard: false,
			set: (on) => change({ hyphenation: on === true }),
		},
		{
			type: "buttons",
			id: "text:align",
			category: "text",
			label: "Align",
			value: text.align,
			standard: "left",
			entries: [...ALIGN],
			set: (key) => change({ align: key as Text["align"] }),
		},
		{
			type: "buttons",
			id: "text:justify",
			category: "text",
			label: "Justify",
			value: text.justify,
			standard: "start",
			entries: [...JUSTIFY],
			set: (key) => change({ justify: key as Text["justify"] }),
		},
		{
			type: "choice",
			id: "text:fontsize",
			category: "text",
			label: "Fontsize",
			value: text.fontSize,
			standard: DEFAULT_FONT_SIZE,
			entries: fontSizeEntries,
			set: (fontSize) => change({ fontSize }),
		},
		{
			type: "number",
			id: "text:innersep",
			category: "text",
			label: "Inner sep",
			value: text.innerSep.value,
			standard: valueLike(DEFAULT_INNER_SEP, text.innerSep),
			unit: text.innerSep.unit,
			slider: { min: 0, max: 10, step: 0.1 },
			typed: { min: 0, max: MAX_LENGTH },
			set: (value) => change({ innerSep: { ...text.innerSep, value } }),
		},
		{
			type: "color",
			id: "text:color",
			category: "text",
			label: "Color",
			value: text.color,
			set: (color) => change({ color: color && hexColor(color) }),
		},
	]
}
