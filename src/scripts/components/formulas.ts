import * as SVG from "@svgdotjs/svg.js"
import { renderMathJax } from "../internal"
import type { TextMetrics } from "../ctikz/runtime"
import { PX } from "../ctikz/svg"
import { fontSizeInPt } from "../utils/textHelper"

/** The boxes that LaTeX typesets for formulas in pt, see Measure. They don't change as long as the font size is the same */
const sizes = new Map<string, TextMetrics>()
const sizeKey = (tex: string) => `${fontSizeInPt()} ${tex}`

/** A formula with its baseline at y = 0, in \normalsize: CircuiTikZ sets labels in the font size of the document */
function renderFormula(tex: string): SVG.G {
	const { element, width, height, baselineAlignmentRatio } = renderMathJax(tex, fontSizeInPt())
	const label = new SVG.G()
	label.addClass("pointerNone")
	label.add(element)
	sizes.set(sizeKey(tex), {
		w: width / PX,
		h: (height * (1 + baselineAlignmentRatio)) / PX,
		d: (-height * baselineAlignmentRatio) / PX,
	})
	return label
}

export function sizeOfFormula(tex: string): TextMetrics {
	if (!sizes.has(sizeKey(tex))) {
		renderFormula(tex)
	}
	return sizes.get(sizeKey(tex))
}

/** A formula on the canvas. It is only rendered again if its text or the font size changed. */
export class FormulaElement {
	private key: string
	public element: SVG.G | null = null

	/** @returns whether there is another element now */
	public show(tex: string): boolean {
		const key = tex && sizeKey(tex)
		if (key === this.key) {
			return false
		}
		this.key = key
		this.element?.remove()
		this.element = tex ? renderFormula(tex) : null
		return true
	}
}
