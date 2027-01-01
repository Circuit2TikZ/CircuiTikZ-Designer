import * as SVG from "@svgdotjs/svg.js"
import { defaultFill, defaultStroke } from "../model/color.ts"
import { resolveSymbolColors } from "./symbolColors.ts"

/** Something that can be drawn in the exported SVG: the views of the components */
export interface SvgPart {
	/** @param defs gets the elements that it refers to, by their IDs */
	toSVG(defs: Map<string, SVG.Element>): SVG.Element
}

/** An SVG whose strokes and areas in the default colors still have variables as colors, see `withColors` */
export interface SvgTemplate {
	markup: string
	box: SVG.Box
}

export type SvgMode = "light" | "dark"

export const svgColors: Record<SvgMode, { stroke: string; fill: string }> = {
	light: { stroke: "#000", fill: "#ffffff" },
	dark: { stroke: "#fff", fill: "#000000" },
}

const INVISIBLE =
	':is([fill-opacity="0"],[fill="none"],[fill="transparent"])' +
	':is([stroke-opacity="0"],[stroke="none"],[stroke-width="0"],[stroke="transparent"])'

export function createSvgTemplate(parts: readonly SvgPart[]): SvgTemplate {
	const svg = new SVG.Svg()
	svg.node.style.fontSize = "10pt"
	svg.node.style.overflow = "visible"
	// the labels (MathJax) inherit "currentColor", which has to follow the export mode instead of defaulting to black
	svg.node.style.color = defaultStroke

	// the referenced elements, e.g. the glyphs of labels
	const defs = new Map<string, SVG.Element>()
	const elements = parts.map((part) => part.toSVG(defs))
	resolveSymbolColors(elements)
	if (defs.size > 0) {
		const element = new SVG.Defs()
		defs.forEach((definition) => element.add(definition))
		svg.add(element)
	}
	elements.forEach((element) => svg.add(element))

	svg.find(INVISIBLE).forEach((element) => element.remove())
	svg.find(".draggable").forEach((element) => element.removeClass("draggable"))

	// Around all elements. Measured in the document: svg.js measures a detached element as a clone with new ids, in which
	// the references to them (e.g. clipping paths) wouldn't work
	const container = document.createElement("div")
	container.style.cssText = "position: absolute; left: -100%; top: -100%; opacity: 0; overflow: hidden"
	container.appendChild(svg.node)
	document.body.appendChild(container)
	const box = svg.bbox()
	container.remove()
	// 2px larger in every direction to not cut off tiny bits of some components
	box.x -= 2
	box.y -= 2
	box.width += 4
	box.height += 4
	svg.viewbox(box)

	const parent = document.createElement("div")
	parent.appendChild(svg.node)
	return { markup: parent.innerHTML.replaceAll("<br>", "<br/>"), box }
}

/**
 * The finished SVG
 *
 * @param fill the color of areas that look like the background, e.g. the middle of ocirc. Also without a solid
 * background, to match whatever the transparent SVG is going to be placed on.
 */
export function withColors({ markup, box }: SvgTemplate, mode: SvgMode, fill: string, hasBackground: boolean): string {
	const colored = markup.replaceAll(defaultStroke, svgColors[mode].stroke).replaceAll(defaultFill, fill)
	// many programs don't support CSS variables, see resolveSymbolColors
	if (colored.includes("var(")) {
		console.warn("The SVG export still contains CSS variables")
	}
	if (!hasBackground) {
		return colored
	}
	const { x, y, width, height } = box
	const background = `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"></rect>`
	// the first child of the root element, so it is drawn behind everything else
	return colored.replace(/^<svg[^>]*>/, (rootTag) => rootTag + background)
}
