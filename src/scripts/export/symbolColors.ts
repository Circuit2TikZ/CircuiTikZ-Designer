import type * as SVG from "@svgdotjs/svg.js"
import { defaultFill, defaultStroke } from "../model/color.ts"

/**
 * The color variables of the symbols and their defaults, as in :root in styles.scss. The theme defaults stay
 * variables, the export replaces them with the colors of the export mode (see `withColors` in svg.ts).
 */
const symbolColorDefaults: Record<string, string> = {
	"--stroke-color": defaultStroke,
	"--fill-color": "none",
	"--background-color": defaultFill,
}

const variablePattern = /var\((--[\w-]+)(?:,[^)]*)?\)/g

/**
 * Replaces the color variables of the symbols in an SVG export with their values, so the export doesn't depend on CSS
 * variables, which many programs don't support.
 *
 * @param elements the exported components, not yet in the document
 */
export function resolveSymbolColors(elements: SVG.Element[]) {
	for (const element of elements) {
		// a short is a line
		for (const path of Array.from(element.node.querySelectorAll<SVGElement>("path, line"))) {
			for (const attribute of ["fill", "stroke"]) {
				const value = path.getAttribute(attribute)
				if (value?.includes("var(")) {
					path.setAttribute(
						attribute,
						value.replace(variablePattern, (match, name: string) =>
							name in symbolColorDefaults ? resolveVariable(path, name) : match
						)
					)
				}
			}
		}

		for (const styled of Array.from(element.node.querySelectorAll<SVGElement>("[style]"))) {
			for (const variable of Object.keys(symbolColorDefaults)) {
				styled.style.removeProperty(variable)
			}
			if (!styled.getAttribute("style")) {
				styled.removeAttribute("style")
			}
		}
	}
}

/**
 * The value of a color variable at a path: set on itself or inherited from an exported ancestor, else the default.
 */
function resolveVariable(path: SVGElement, variable: string): string {
	for (let element: Element | null = path; element; element = element.parentElement) {
		if (element instanceof SVGElement) {
			const value = element.style.getPropertyValue(variable).trim()
			if (value) {
				return value
			}
		}
	}
	return symbolColorDefaults[variable]
}
