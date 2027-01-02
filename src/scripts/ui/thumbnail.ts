import * as SVG from "@svgdotjs/svg.js"
import { type LibraryComponent, type LibraryPreset, presetOptions } from "../ctikz/library"
import { drawNode, drawPathSymbol } from "../ctikz/nodeDrawing"
import type { PathOp } from "../ctikz/runtime"
import { measure, toSvg } from "../ctikz/svg"
import { createSvgElement } from "../export/svgElement"
import { defaultFill, defaultStroke } from "../model/color"
import { drawSafely } from "../model/drawing"
import type { Vector } from "../model/values"

let count = 0

/**
 * The drawing of a new component in the default colors, for the library
 *
 * @param option is switched on
 */
export const createThumbnail = (
	symbol: LibraryComponent,
	preset?: LibraryPreset,
	option?: string,
	keepsLineWidth?: boolean
): SVG.Svg => svgOf([{ ops: drawThumbnail(symbol, preset, option) }], keepsLineWidth)

export function drawThumbnail(symbol: LibraryComponent, preset?: LibraryPreset, option?: string): PathOp[] {
	const placement = { direction: 0, mirror: false, invert: false, scale: 1, voltageConvention: "noold" }
	// the first one of each choice that can't be empty
	const defaults = symbol.choices.filter((choice) => !choice.selectNone).map((choice) => choice.options[0].name)
	const names = preset ? presetOptions(symbol, preset.options) : [...defaults, ...(option ? [option] : [])]
	const drawing = drawSafely(symbol.id, names, defaults, { x: 1, y: 1 }, (options) =>
		symbol.type === "node" ?
			drawNode(symbol.id, options, null)
		:	drawPathSymbol(symbol.id, options, null, placement)
	)
	return drawing.ops
}

interface Part {
	ops: PathOp[]
	at?: Vector
	isMirrored?: boolean
	isInverted?: boolean
}
/**
 * Generated drawings in the default colors, as one picture
 *
 * @param keepsLineWidth whether its lines stay as wide as on the canvas in any size. Otherwise, they are scaled, too.
 */
export function svgOf(parts: readonly Part[], keepsLineWidth = true) {
	const svg = new SVG.Svg()
	const palette = {
		current: defaultStroke,
		initial: defaultStroke,
		document: defaultStroke,
		black: defaultStroke,
		white: defaultFill,
	}
	let box: SVG.Box | null = null
	for (const { ops, at = { x: 0, y: 0 }, isMirrored, isInverted } of parts) {
		const group = svg.group()
		const [scaleX, scaleY] = [isInverted ? -1 : 1, isMirrored ? -1 : 1]
		group.attr("transform", `translate(${at.x} ${at.y}) scale(${scaleX} ${scaleY})`)
		group.node.append(...toSvg(ops, palette, { x: 0, y: 0 }, `thumbnail-${count++}-`).map(createSvgElement))
		// the bounds are without the width of the lines
		const { bounds, maxStroke } = measure(ops)
		const width = bounds.x2 - bounds.x1 + maxStroke
		const height = bounds.y2 - bounds.y1 + maxStroke
		const x = at.x + (isInverted ? -bounds.x2 : bounds.x1) - maxStroke / 2
		const y = at.y + (isMirrored ? -bounds.y2 : bounds.y1) - maxStroke / 2
		const part = new SVG.Box(x, y, width, height)
		box = box ? box.merge(part) : part
	}
	if (keepsLineWidth) svg.find("g *").forEach((element) => element.attr("vector-effect", "non-scaling-stroke"))
	return svg.viewbox(box).size(box.w, box.h)
}
