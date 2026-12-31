import * as SVG from "@svgdotjs/svg.js"
import type { ComponentSymbol, SymbolOption } from "../components/componentSymbol"
import { CanvasController, defaultFill, defaultStroke, getBaseFontSize, defaultFontSize } from "../internal"
import type { Annotation, LabelFont, TextPlacement } from "../ctikz/annotations"
import { drawNode, drawPathSymbol, drawPole, type NodeDrawing } from "../ctikz/nodeDrawing"
import { outlineTexts } from "../ctikz/texts"
import { TEXTS } from "../../generated/ctikz/texts"
import type { PathOp } from "../ctikz/runtime"
import { measure, type Palette, PX, type SvgElement, toSvg } from "../ctikz/svg"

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

/** A pin or the text position, relative to the origin of the drawing */
export type SymbolAnchor = {
	name: string
	point: SVG.Point
}

/** The geometry of a component */
export type SymbolGeometry = {
	/** the origin of the drawing */
	mid: SVG.Point
	viewBox: SVG.Box
	pins: SymbolAnchor[]
	textPosition: SymbolAnchor
	maxStroke: number
	/**
	 * The real CircuiTikZ anchor point for an arbitrary named anchor (e.g. "north", "south east"), relative to the
	 * origin of the drawing like {@link pins} and {@link textPosition} (add {@link mid} to get viewBox-relative
	 * coordinates). Null if this shape doesn't define that anchor.
	 */
	namedAnchor(name: string): SVG.Point | null
}

const reportedDrawings = new Set<string>()

/**
 * Draws a component. If the generated code can't draw it with these options (e.g. an invalid combination), it is drawn
 * with the options of a new component, and if that fails, too, as a crossed out box. So it can always be selected,
 * changed and deleted. Its options stay as they are.
 *
 * @param scale the size of the box
 */
export function drawComponent(
	symbol: ComponentSymbol,
	options: string[],
	scale: { x: number; y: number },
	draw: (options: string[]) => NodeDrawing | null
): NodeDrawing {
	const drawing = draw(options)
	if (drawing) {
		return drawing
	}
	// once, not for each step of e.g. a slider
	const description = `"${symbol.tikzName}" with the options "${options.join(", ")}"`
	if (!reportedDrawings.has(description)) {
		reportedDrawings.add(description)
		console.warn(`${description} can't be drawn, its default drawing is shown instead`)
	}
	return draw(optionNames(symbol.defaultOptions)) ?? createPlaceholder(scale)
}

const optionNames = (options: SymbolOption[]) => options.map((option) => option.name)

/** A crossed out box with the anchors which every component needs */
function createPlaceholder(scale: { x: number; y: number }): NodeDrawing {
	// in pt
	const [x, y] = [15 * scale.x, 10 * scale.y]
	const ops: PathOp[] = [
		{ op: "M", p: [-x, -y] },
		{ op: "L", p: [x, -y] },
		{ op: "L", p: [x, y] },
		{ op: "L", p: [-x, y] },
		{ op: "Z" },
		{ op: "M", p: [-x, -y] },
		{ op: "L", p: [x, y] },
		{ op: "M", p: [-x, y] },
		{ op: "L", p: [x, -y] },
		{
			op: "use",
			mode: "stroke",
			lw: 0.4,
			cap: "butt",
			join: "miter",
			stroke: ".",
			fill: ".",
			strokeOpacity: 1,
			fillOpacity: 1,
			dash: [],
			dashPhase: 0,
			miter: 10,
			evenodd: false,
			clip: [],
		},
	]
	const anchors: Record<string, { x: number; y: number }> = {
		center: { x: 0, y: 0 },
		left: { x: -x * PX, y: 0 },
		right: { x: x * PX, y: 0 },
	}
	return { ops, params: {}, oriented: false, start: "left", end: "right", anchor: (name) => anchors[name] ?? null }
}

/**
 * The geometry of a generated drawing: the box starts at (0,0).
 *
 * @param pinNames the anchors which are offered as pins
 */
export function geometryOfDrawing(drawing: NodeDrawing, pinNames: string[]): SymbolGeometry {
	const { bounds, maxStroke } = measure(drawing.ops)
	const createAnchor = (name: string, anchorName = name): SymbolAnchor[] => {
		const point = drawing.anchor(anchorName)
		if (!point) {
			return []
		}
		return [{ name, point: new SVG.Point(point.x, point.y) }]
	}
	return {
		mid: new SVG.Point(-bounds.x1, -bounds.y1),
		viewBox: new SVG.Box(0, 0, bounds.x2 - bounds.x1, bounds.y2 - bounds.y1),
		pins: pinNames.flatMap((name) => createAnchor(name)),
		textPosition: createAnchor("text")[0] ?? createAnchor("center")[0],
		maxStroke,
		namedAnchor: (name: string) => {
			const point = drawing.anchor(name)
			return point ? new SVG.Point(point.x, point.y) : null
		},
	}
}

/** The geometry of a path component: also the points where its leads end, relative to the origin of the drawing */
export type PathSymbolGeometry = SymbolGeometry & { start: SVG.Point; end: SVG.Point }

/** The same for a path component */
export function geometryOfPathDrawing(drawing: NodeDrawing, pinNames: string[]): PathSymbolGeometry {
	return {
		...geometryOfDrawing(drawing, pinNames),
		start: new SVG.Point(drawing.anchor(drawing.start)),
		end: new SVG.Point(drawing.anchor(drawing.end)),
	}
}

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
	const drawing = drawComponent(symbol, tikzOptions, { x: 1, y: 1 }, (options) =>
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
export function renderAnnotation(annotation: Annotation, start: SVG.Point): SVG.G {
	const group = new SVG.G()
	const ops = outlineTexts(annotation.ops, TEXTS)
	if (typeof ops !== "string") {
		group.node.append(...toSvg(ops, pathPalette, start, "").map(createSvgElement))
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

/**
 * A pole of a path component, see movePole
 *
 * @param settings `\ctikzset` keys of the component, see preparePole
 * @param lineWidth `line width` of the path in pt
 */
export function createPole(name: string, scale: number, settings = "", lineWidth?: number): SVG.Element {
	const pole = CanvasController.instance.canvas.group()
	const drawing = drawPole(name, null, scale, settings, lineWidth) ?? drawPole(name, null, scale, "", lineWidth)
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

export function movePole(pole: SVG.Element, position: SVG.Point) {
	pole.transform(new SVG.Matrix({ translate: position }))
}
