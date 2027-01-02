import * as SVG from "@svgdotjs/svg.js"
import type { Annotation, TextPlacement } from "../ctikz/annotations"
import type { NodeDrawing } from "../ctikz/nodeDrawing"
import { outlineTexts } from "../ctikz/texts"
import { createSvgElement } from "../export/svgElement"
import { defaultStroke } from "../model/color"
import { TEXTS } from "../../generated/ctikz/texts"
import { measure, type Palette, PX, toSvg } from "../ctikz/svg"

/**
 * The colors of a generated drawing on a path. The color of a component in `to[…]` applies to everything which has no
 * color of its own: a fixed black stays black, as do the lines and signs of voltages (but not their arrow tips). The fill
 * color is only for the parts which ask for it (unlike in a node).
 */
export const pathPalette: Palette = {
	current: "var(--stroke-color)",
	initial: "var(--stroke-color)",
	document: "var(--stroke-color)",
	black: defaultStroke,
	white: "var(--background-color)",
}

let drawingCount = 0

/** A prefix for the ids in a drawing (clipping paths), unique in the document */
export function createDrawingIdPrefix(): string {
	return `node-drawing-${drawingCount++}-`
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

/** @param drawing null if the pole can't be drawn */
export function renderPole(name: string, drawing: NodeDrawing | null): SVG.Element {
	const pole = new SVG.G()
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
