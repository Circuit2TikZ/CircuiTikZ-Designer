import type { SvgElement } from "../ctikz/svg.ts"

/** Creates the element, and the ones in it, for the page */
export function createSvgElement(element: SvgElement): SVGElement {
	const node = document.createElementNS("http://www.w3.org/2000/svg", element.tag)
	for (const [name, value] of Object.entries(element.attrs)) {
		node.setAttribute(name, value)
	}
	node.append(...(element.children ?? []).map(createSvgElement))
	return node
}
