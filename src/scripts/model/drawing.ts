import type { NodeDrawing } from "../ctikz/nodeDrawing.ts"
import type { PathOp } from "../ctikz/runtime.ts"
import { measure, PX } from "../ctikz/svg.ts"
import type { Vector } from "./values.ts"

const reportedDrawings = new Set<string>()

/**
 * Draws a component. If the generated code can't draw it with these options (e.g. an invalid combination), it is drawn
 * with the options of a new component, and if that fails, too, as a crossed out box. So it can always be selected,
 * changed and deleted. Its options stay as they are.
 *
 * @param scale the size of the box
 */
export function drawSafely(
	name: string,
	options: string[],
	defaultOptions: string[],
	scale: Vector,
	draw: (options: string[]) => NodeDrawing | null
): NodeDrawing {
	const drawing = draw(options)
	if (drawing) {
		return drawing
	}
	// once, not for each step of e.g. a slider
	const description = `"${name}" with the options "${options.join(", ")}"`
	if (!reportedDrawings.has(description)) {
		reportedDrawings.add(description)
		console.warn(`${description} can't be drawn, its default drawing is shown instead`)
	}
	return draw(defaultOptions) ?? createPlaceholder(scale)
}

/** A crossed out box with the anchors which every component needs */
function createPlaceholder(scale: Vector): NodeDrawing {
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
	const anchors: Record<string, Vector> = {
		center: { x: 0, y: 0 },
		left: { x: -x * PX, y: 0 },
		right: { x: x * PX, y: 0 },
	}
	return { ops, params: {}, oriented: false, start: "left", end: "right", anchor: (name) => anchors[name] ?? null }
}

/** A pin or the text position, relative to the origin of the drawing */
export interface Anchor {
	name: string
	point: Vector
}

/** Where the parts of a drawing are in its box, which starts at (0,0) */
export interface DrawingGeometry {
	/** The origin of the drawing */
	mid: Vector
	/** The size of the box */
	size: Vector
	/** The widest line of the drawing */
	maxStroke: number
	pins: Anchor[]
}

/** @param pinNames the anchors which are offered as pins */
export function geometryOf(drawing: NodeDrawing, pinNames: string[]): DrawingGeometry {
	const { bounds, maxStroke } = measure(drawing.ops)
	return {
		mid: { x: -bounds.x1, y: -bounds.y1 },
		size: { x: bounds.x2 - bounds.x1, y: bounds.y2 - bounds.y1 },
		maxStroke,
		pins: pinNames.flatMap((name) => {
			const point = drawing.anchor(name)
			return point ? [{ name, point }] : []
		}),
	}
}
