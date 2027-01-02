import type { TextMetrics } from "../ctikz/runtime.ts"
import type { ComponentId } from "./component.ts"
import type { Vector } from "./values.ts"

/** The smallest and the largest coordinates, in px */
export interface Box {
	readonly min: Vector
	readonly max: Vector
}

/**
 * The sizes that only the browser knows. The canvas implements it, the tests have a replacement. Everything else in
 * `model/` can be calculated without a browser.
 */
export interface Measure {
	/** The box that LaTeX sets for the text of a label in \normalsize, in pt. The origin is the start of its baseline. */
	label(text: string): TextMetrics
	/** Where a component is on the canvas, with its labels */
	bounds(id: ComponentId): Box
}
