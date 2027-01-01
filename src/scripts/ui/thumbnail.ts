import * as SVG from "@svgdotjs/svg.js"
import { type LibraryComponent, type LibraryPreset, presetOptions } from "../ctikz/library"
import { drawNode, drawPathSymbol } from "../ctikz/nodeDrawing"
import { measure, toSvg } from "../ctikz/svg"
import { createSvgElement } from "../export/svgElement"
import { defaultFill, defaultStroke } from "../model/color"
import { drawSafely } from "../model/drawing"

let count = 0

/**
 * The drawing of a new component in the default colors, for the library
 *
 * @param option is switched on
 */
export function createThumbnail(symbol: LibraryComponent, preset?: LibraryPreset, option?: string): SVG.Svg {
	const placement = { direction: 0, mirror: false, invert: false, scale: 1, voltageConvention: "noold" }
	// the first one of each choice that can't be empty
	const defaults = symbol.choices.filter((choice) => !choice.selectNone).map((choice) => choice.options[0].name)
	const names = preset ? presetOptions(symbol, preset.options) : [...defaults, ...(option ? [option] : [])]
	const drawing = drawSafely(symbol.id, names, defaults, { x: 1, y: 1 }, (options) =>
		symbol.type === "node" ?
			drawNode(symbol.id, options, null)
		:	drawPathSymbol(symbol.id, options, null, placement)
	)
	const svg = new SVG.Svg()
	const palette = {
		current: defaultStroke,
		initial: defaultStroke,
		document: defaultStroke,
		black: defaultStroke,
		white: defaultFill,
	}
	svg.node.append(...toSvg(drawing.ops, palette, { x: 0, y: 0 }, `thumbnail-${count++}-`).map(createSvgElement))
	// the bounds are without the width of the lines
	const { bounds, maxStroke } = measure(drawing.ops)
	const width = bounds.x2 - bounds.x1 + maxStroke
	const height = bounds.y2 - bounds.y1 + maxStroke
	return svg.viewbox(bounds.x1 - maxStroke / 2, bounds.y1 - maxStroke / 2, width, height).size(width, height)
}
