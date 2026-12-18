import * as SVG from "@svgdotjs/svg.js"
import type { TikZAnchor, Variant } from "../components/componentSymbol"
import type { NodeDrawing } from "../ctikz/nodeDrawing"
import { measure, type Palette, type SvgElement, toSvg } from "../ctikz/svg"

/**
 * Developer switch to compare the generated drawings with symbols.svg: "symbols" in this local storage item draws all
 * components with their symbols.
 */
export const useGeneratedDrawings = localStorage.getItem("circuitikz-designer-nodes") !== "symbols"

let drawingCount = 0

/** A prefix for the ids in a drawing (clipping paths), unique in the document */
export function createDrawingIdPrefix(): string {
	return `node-drawing-${drawingCount++}-`
}

/**
 * The geometry of a generated drawing, in the form of a symbol variant: the box starts at (0,0). Which anchors are
 * offered as pins comes from the symbol, their positions from the generated code.
 */
export function variantOfDrawing(drawing: NodeDrawing, symbolVariant: Variant): Variant {
	const { bounds, maxStroke } = measure(drawing.ops)
	const anchorOf = (anchor: TikZAnchor): TikZAnchor => {
		const name =
			anchor.name === "START" ? drawing.start
			: anchor.name === "END" ? drawing.end
			: anchor.name
		const point = drawing.anchor(name)
		if (!point) {
			return anchor
		}
		return { ...anchor, x: new SVG.Number(point.x), y: new SVG.Number(point.y), point: new SVG.Point(point) }
	}
	return {
		...symbolVariant,
		mid: new SVG.Point(-bounds.x1, -bounds.y1),
		viewBox: new SVG.Box(0, 0, bounds.x2 - bounds.x1, bounds.y2 - bounds.y1),
		pins: symbolVariant.pins.map(anchorOf),
		textPosition: anchorOf(symbolVariant.textPosition),
		defaultAnchor: anchorOf(symbolVariant.defaultAnchor),
		maxStroke,
	}
}

/**
 * Replaces the content of a group by a generated drawing.
 *
 * @param origin where the origin of the drawing goes
 * @param box this area is clickable, like in the symbols
 */
export function renderDrawing(
	group: SVG.Element,
	drawing: NodeDrawing,
	palette: Palette,
	origin: SVG.Point,
	box: SVG.Box,
	idPrefix: string
) {
	group.node.replaceChildren(...toSvg(drawing.ops, palette, origin, idPrefix).map(createSvgElement))
	const background = new SVG.Rect().size(box.w, box.h).move(box.x, box.y).fill("transparent").stroke("none")
	group.add(background.addClass("clickBackground"))
}

/**
 * svg.js gives copied elements new ids, but the references to the clipping paths still have the old ones. The old ids
 * are unique in the export, since every component has its own.
 */
export function keepClipPathIds(original: SVG.Element, copy: SVG.Element) {
	const clipPaths = original.node.querySelectorAll("clipPath")
	copy.node.querySelectorAll("clipPath").forEach((clipPath, index) => {
		clipPath.id = clipPaths[index].id
	})
}

function createSvgElement(element: SvgElement): SVGElement {
	const node = document.createElementNS("http://www.w3.org/2000/svg", element.tag)
	for (const [name, value] of Object.entries(element.attrs)) {
		node.setAttribute(name, value)
	}
	node.append(...(element.children ?? []).map(createSvgElement))
	return node
}
