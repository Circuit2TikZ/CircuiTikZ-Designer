import * as SVG from "@svgdotjs/svg.js"
import { mathOf, textAsFormula } from "../../ctikz/latexText"
import type { TextMetrics } from "../../ctikz/runtime"
import { PX } from "../../ctikz/svg"
import { fontSizeInPt, renderMathJax } from "../textHelper"

/** The boxes that LaTeX typesets for labels in pt, see Measure. They don't change as long as the font size is the same */
const sizes = new Map<string, TextMetrics>()
const sizeKey = (text: string) => `${fontSizeInPt()} ${text}`

/** A label with its baseline at y = 0, in \normalsize: CircuiTikZ sets labels in the font size of the document */
function renderLabel(text: string): SVG.G {
	const formula = mathOf(text) ?? textAsFormula(text)
	const { element, width, height, baselineAlignmentRatio } = renderMathJax(formula, fontSizeInPt())
	const label = new SVG.G()
	label.addClass("pointerNone")
	label.add(element)
	sizes.set(sizeKey(text), {
		w: width / PX,
		h: (height * (1 + baselineAlignmentRatio)) / PX,
		d: (-height * baselineAlignmentRatio) / PX,
	})
	return label
}

export function sizeOfLabel(text: string): TextMetrics {
	if (!sizes.has(sizeKey(text))) {
		renderLabel(text)
	}
	return sizes.get(sizeKey(text))
}

/** The text of a label on the canvas. It is only rendered again if the text or the font size changed. */
export class LabelText {
	private key: string
	public element: SVG.G | null = null

	/** @returns whether there is another element now */
	public show(text: string): boolean {
		const key = text && sizeKey(text)
		if (key === this.key) {
			return false
		}
		this.key = key
		this.element?.remove()
		this.element = text ? renderLabel(text) : null
		return true
	}
}
