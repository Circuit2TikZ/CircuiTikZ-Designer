import * as SVG from "@svgdotjs/svg.js"
import type { ComponentSymbol, TikZAnchor, Variant } from "../components/componentSymbol"
import { CanvasController, defaultFill, defaultStroke, getBaseFontSize, defaultFontSize } from "../internal"
import type { Annotation, LabelFont, TextPlacement } from "../ctikz/annotations"
import { drawNode, drawPathSymbol, drawPole, type NodeDrawing } from "../ctikz/nodeDrawing"
import { outlineTexts } from "../ctikz/texts"
import { TEXTS } from "../../generated/ctikz/texts"
import { measure, type Palette, PX, type SvgElement, toSvg } from "../ctikz/svg"

/**
 * Developer switch to compare the generated drawings with symbols.svg: "symbols" in this local storage item draws all
 * components with their symbols.
 */
export const useGeneratedDrawings = localStorage.getItem("circuitikz-designer-nodes") !== "symbols"

/**
 * The colors of a generated drawing on a path. The color of a component in `to[…]` applies to everything which has no
 * color of its own. Its fill color is only for the parts which ask for it (unlike in a node).
 */
export const pathPalette: Palette = {
	current: "var(--stroke-color)",
	initial: "var(--stroke-color)",
	black: "var(--stroke-color)",
	white: "var(--background-color)",
}

let drawingCount = 0

/** A prefix for the ids in a drawing (clipping paths), unique in the document */
export function createDrawingIdPrefix(): string {
	return `node-drawing-${drawingCount++}-`
}

/** The geometry of a component */
export type SymbolGeometry = Pick<Variant, "mid" | "viewBox" | "pins" | "textPosition" | "maxStroke">

/**
 * The geometry of a generated drawing: the box starts at (0,0).
 *
 * @param pinNames the anchors which are offered as pins
 */
export function geometryOfDrawing(drawing: NodeDrawing, pinNames: string[]): SymbolGeometry {
	const { bounds, maxStroke } = measure(drawing.ops)
	const createAnchor = (name: string, anchorName = name): TikZAnchor[] => {
		const point = drawing.anchor(anchorName)
		if (!point) {
			return []
		}
		const { x, y } = point
		return [{ name, x: new SVG.Number(x), y: new SVG.Number(y), point: new SVG.Point(x, y), isDefault: false }]
	}
	return {
		mid: new SVG.Point(-bounds.x1, -bounds.y1),
		viewBox: new SVG.Box(0, 0, bounds.x2 - bounds.x1, bounds.y2 - bounds.y1),
		pins: pinNames.flatMap((name) => createAnchor(name)),
		textPosition: createAnchor("text")[0] ?? createAnchor("center")[0],
		maxStroke,
	}
}

/** The same for a path component, whose ends are the pins START and END */
export function geometryOfPathDrawing(drawing: NodeDrawing, pinNames: string[]): SymbolGeometry {
	const geometry = geometryOfDrawing(drawing, [drawing.start, drawing.end, ...pinNames])
	geometry.pins[0].name = "START"
	geometry.pins[1].name = "END"
	return geometry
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

/** The drawing of a new component in the default colors, for the library */
export function createThumbnail(symbol: ComponentSymbol): SVG.Svg {
	const options = symbol.defaultOptions.map((option) => option.name)
	const drawing =
		symbol.isNodeSymbol ?
			drawNode(symbol.tikzName, options, null)
		:	drawPathSymbol(symbol.tikzName, options, null, {
				direction: 0,
				mirror: false,
				invert: false,
				scale: 1,
				voltageConvention: "noold",
			})
	const svg = new SVG.Svg()
	if (!drawing) {
		return svg
	}
	const palette = { current: defaultStroke, initial: defaultStroke, black: defaultStroke, white: defaultFill }
	svg.node.append(...toSvg(drawing.ops, palette, { x: 0, y: 0 }, createDrawingIdPrefix()).map(createSvgElement))
	// the bounds are without the width of the lines
	const { bounds, maxStroke } = measure(drawing.ops)
	const width = bounds.x2 - bounds.x1 + maxStroke
	const height = bounds.y2 - bounds.y1 + maxStroke
	return svg.viewbox(bounds.x1 - maxStroke / 2, bounds.y1 - maxStroke / 2, width, height).size(width, height)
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

/** The lines, arrows and signs of a voltage or current. The path starts at `start`. */
export function renderAnnotation(annotation: Annotation, start: SVG.Point): SVG.G {
	const group = new SVG.G()
	// the color of a component only applies to the arrow tips of its annotations, not to their lines and signs
	const palette = { ...pathPalette, black: defaultStroke }
	const ops = outlineTexts(annotation.ops, TEXTS)
	if (typeof ops !== "string") {
		group.node.append(...toSvg(ops, palette, start, "").map(createSvgElement))
	}
	return group
}

/** Moves a label, whose baseline starts at its origin, to its place on a path which starts at `start` */
export function moveLabel(label: SVG.Element, placement: TextPlacement, start: SVG.Point) {
	label.transform(
		new SVG.Matrix({
			rotate: -placement.rotation,
			origin: [0, 0],
			translate: [start.x + placement.x * PX, start.y - placement.y * PX],
		})
	)
}

/** From the first to the second of two points on the canvas, in pt with y up */
export function toTikzVector([from, to]: SVG.Point[]) {
	// without the rounding errors of moving, see createPathPlacer
	const round = (length: number) => Math.round(length * 1e6) / 1e6
	return { x: round((to.x - from.x) / PX), y: round((from.y - to.y) / PX) }
}

/** The font of labels: \normalsize of the document class */
export function labelFont(): LabelFont {
	return { size: defaultFontSize.size, baselineskip: { 10: 12, 11: 13.6, 12: 14.5 }[getBaseFontSize()] }
}

/** A pole of a path component, see movePole */
export function createPole(name: string, scale: number): SVG.Element {
	const drawing = useGeneratedDrawings ? drawPole(name, null, scale) : null
	if (!drawing) {
		return CanvasController.instance.canvas.use("node_" + name)
	}
	// around the origin
	const { x1, y1, x2, y2 } = measure(drawing.ops).bounds
	const box = new SVG.Box(x1, y1, x2 - x1, y2 - y1)
	const pole = CanvasController.instance.canvas.group()
	renderDrawing(pole, drawing, pathPalette, new SVG.Point(), box, createDrawingIdPrefix())
	return pole
}

export function movePole(pole: SVG.Element, position: SVG.Point, scale: number) {
	if (pole instanceof SVG.G) {
		pole.transform(new SVG.Matrix({ translate: position }))
		return
	}
	// a symbol
	const bbox = pole.bbox()
	const point = new SVG.Point(bbox.w / 2, bbox.h / 2)
	pole.transform(
		new SVG.Matrix({ scale, translate: point.mul(-1), origin: point }).lmultiply({ translate: position })
	)
}
