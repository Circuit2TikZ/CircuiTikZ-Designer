// MathJax is bundled with the app. This is the variant with all TeX extensions included: the synchronous
// tex2svg() used for the labels can't wait for the lazily loaded extensions of the plain tex-svg.js.
import mathJaxUrl from "mathjax/es5/tex-svg-full.js?url"
import { setTypesetter } from "../ctikz/texts"
import { typesetText } from "./typeset"

/** Loads MathJax, which is used for the labels */
export function loadMathJax(): Promise<void> {
	return new Promise((resolve, reject) => {
		if (!("MathJax" in window)) {
			;(window as any).MathJax = {
				tex: {
					inlineMath: { "[+]": [["$", "$"]] },
				},
			}
		}
		const script = document.createElement("script")
		script.src = mathJaxUrl
		script.addEventListener("load", () => {
			completeMathJaxRanges()
			setTypesetter(typesetText)
			resolve()
		})
		script.addEventListener("error", () => reject(new Error("MathJax could not be loaded")))
		document.head.appendChild(script)
	})
}

/**
 * MathJax 3 has a table with the kind of each Unicode block and throws an error for characters of the missing blocks, e.g.
 * € and other currency signs, unless they are in \text. So the missing blocks are added as ordinary symbols, like £.
 */
function completeMathJaxRanges() {
	type Range = [first: number, last: number, texClass: number, node: string]
	// @ts-ignore
	const ranges: Range[] = window.MathJax._.core.MmlTree.OperatorDictionary.RANGES
	const missing: Range[] = []
	let next = 0xa0
	for (const [first, last] of ranges) {
		if (first > next) {
			missing.push([next, first - 1, 0, "mo"])
		}
		next = Math.max(next, last + 1)
	}
	missing.push([next, 0x10ffff, 0, "mo"])
	ranges.push(...missing)
	// MathJax stops searching at the first block after the character
	ranges.sort((a, b) => a[0] - b[0])
}
