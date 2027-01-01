import * as SVG from "@svgdotjs/svg.js"
import type { ComponentSymbol, SymbolOption } from "../components/componentSymbol"
import { CanvasController, defaultFill, defaultStroke } from "../internal"
import type { Annotation, LabelFont, TextPlacement } from "../ctikz/annotations"
import { drawNode, drawPathSymbol, drawPole, type NodeDrawing } from "../ctikz/nodeDrawing"
import { outlineTexts } from "../ctikz/texts"
import { drawSafely } from "../model/drawing"
import { TEXTS } from "../../generated/ctikz/texts"
import { measure, type Palette, PX, type SvgElement, toSvg } from "../ctikz/svg"
import { fontSizeInPt, getBaseFontSize } from "./textHelper"

/**
 * The colors of a generated drawing on a path. The color of a component in `to[…]` applies to everything which has no
 * color of its own: a fixed black stays black, as do the lines and signs of voltages (but not their arrow tips). The fill
 * color is only for the parts which ask for it (unlike in a node).
 */
export const pathPalette: Palette = {
	current: "var(--stroke-color)",
	initial: "var(--stroke-color)",
	document: "var(--stroke-color)",
	// defaultStroke, which isn't initialized yet when this module is loaded (circular imports)
	black: "var(--default-stroke-color)",
	white: "var(--background-color)",
}

let drawingCount = 0

/** A prefix for the ids in a drawing (clipping paths), unique in the document */
export function createDrawingIdPrefix(): string {
	return `node-drawing-${drawingCount++}-`
}

const optionNames = (options: SymbolOption[]) => options.map((option) => option.name)

/**
 * Replaces the content of a group by a generated drawing.
 *
 * @param origin where the origin of the drawing goes
 * @param box this area is clickable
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

/** The drawing of a new component in the default colors, for the library */
export function createThumbnail(symbol: ComponentSymbol, tikzOptions = optionNames(symbol.defaultOptions)): SVG.Svg {
	const placement = { direction: 0, mirror: false, invert: false, scale: 1, voltageConvention: "noold" }
	const drawing = drawSafely(
		symbol.tikzName,
		tikzOptions,
		optionNames(symbol.defaultOptions),
		{ x: 1, y: 1 },
		(options) =>
			symbol.isNodeSymbol ?
				drawNode(symbol.tikzName, options, null)
			:	drawPathSymbol(symbol.tikzName, options, null, placement)
	)
	const svg = new SVG.Svg()
	const palette = {
		current: defaultStroke,
		initial: defaultStroke,
		document: defaultStroke,
		black: defaultStroke,
		white: defaultFill,
	}
	svg.node.append(...toSvg(drawing.ops, palette, { x: 0, y: 0 }, createDrawingIdPrefix()).map(createSvgElement))
	// the bounds are without the width of the lines
	const { bounds, maxStroke } = measure(drawing.ops)
	const width = bounds.x2 - bounds.x1 + maxStroke
	const height = bounds.y2 - bounds.y1 + maxStroke
	return svg.viewbox(bounds.x1 - maxStroke / 2, bounds.y1 - maxStroke / 2, width, height).size(width, height)
}

function createSvgElement(element: SvgElement): SVGElement {
	const node = document.createElementNS("http://www.w3.org/2000/svg", element.tag)
	for (const [name, value] of Object.entries(element.attrs)) {
		node.setAttribute(name, value)
	}
	node.append(...(element.children ?? []).map(createSvgElement))
	return node
}

/** The lines, arrows and signs of a voltage or current. The path starts at `start`. */
export function renderAnnotation(annotation: Annotation, start: { x: number; y: number }): SVG.G {
	const group = new SVG.G()
	const ops = outlineTexts(annotation.ops, TEXTS)
	if (typeof ops !== "string") {
		group.node.append(...toSvg(ops, pathPalette, start, "").map(createSvgElement))
	}
	return group
}

/** Moves a label, whose baseline starts at its origin, to its place on a path which starts at `start` */
export function moveLabel(label: SVG.Element, placement: TextPlacement, start: { x: number; y: number }) {
	label.transform(
		new SVG.Matrix({
			rotate: -placement.rotation,
			origin: [0, 0],
			translate: [start.x + placement.x * PX, start.y - placement.y * PX],
		})
	)
}

/** The font of labels: \normalsize of the document class */
export function labelFont(): LabelFont {
	return { size: fontSizeInPt(), baselineskip: { 10: 12, 11: 13.6, 12: 14.5 }[getBaseFontSize()] }
}

/** @param drawing null if the pole can't be drawn */
export function renderPole(name: string, drawing: NodeDrawing | null): SVG.Element {
	const pole = CanvasController.instance.canvas.group()
	if (!drawing) {
		console.warn(`The pole "${name}" can't be drawn`)
		return pole
	}
	// around the origin
	const { x1, y1, x2, y2 } = measure(drawing.ops).bounds
	const box = new SVG.Box(x1, y1, x2 - x1, y2 - y1)
	renderDrawing(pole, drawing, pathPalette, new SVG.Point(), box, createDrawingIdPrefix())
	return pole
}

export function movePole(pole: SVG.Element, { x, y }: { x: number; y: number }) {
	pole.transform(new SVG.Matrix({ translate: [x, y] }))
}

/**
 * Sets a color variable of an element, or removes it for null, so the default from styles.scss applies.
 */
export function setColorVariable(element: SVG.Element, variable: string, color: string | null) {
	if (color === null) {
		element.node.style.removeProperty(variable)
	} else {
		element.node.style.setProperty(variable, color)
	}
}
