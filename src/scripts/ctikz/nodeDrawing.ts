import * as generated from "../../generated/ctikz/components.ts"
import { OPTIONS } from "../../generated/ctikz/options.ts"
import { TEXTS } from "../../generated/ctikz/texts.ts"
import { applyOptions, setComponentFill } from "./optstore.ts"
import { Runtime, type Op, type PathOp, type Point, type TextMetrics } from "./runtime.ts"
import { PX } from "./svg.ts"
import { outlineTexts } from "./texts.ts"

type Params = Record<string, unknown>
type DrawFunction = (rt: Runtime, p: Params) => void
type AnchorFunction = (rt: Runtime, p: Params, name: string) => Point

const functions = generated as unknown as Record<string, DrawFunction | AnchorFunction | Params>

/** The package options which the app assumes (see the help page): \usepackage[european]{circuitikz} */
const PACKAGE_OPTIONS =
	"voltage=european, current=european, inductor=european, resistor=european, logic ports=european, gas filled surge arrester choice=european"

/**
 * \ctikzset options of the whole document, lowest precedence first: the package options, then the style preset, then
 * the global defaults. The options of a component win over them.
 */
export const documentOptions = { package: PACKAGE_OPTIONS, preset: "", defaults: "" }

/** The rotation in degrees (counterclockwise) and the scale (negative: mirrored) of a node */
export interface Orientation {
	rotation: number
	scaleX: number
	scaleY: number
}

export interface NodeDrawing {
	ops: PathOp[]
	/** Whether the drawing depends on the orientation of the node, e.g. because its text is always upright */
	oriented: boolean
	/** An anchor relative to the node's origin, in px with y down. Null if the shape doesn't have it. */
	anchor(name: string): Point | null
}

/**
 * Draws a CircuiTikZ node with the generated code. Returns null if the generated code can't draw it (yet), because it
 * draws a text that isn't in the text table or has an option which isn't modelled: such a node has to be drawn with
 * its symbol in symbols.svg.
 *
 * @param name the first TikZ option of the node, e.g. "nmos"
 * @param options the other TikZ options, e.g. "bodydiode"
 * @param fill the fill color, if the node has one
 * @param orientation the rotation and the scale of the node
 */
export function drawNode(
	name: string,
	options: string[],
	fill: string | null,
	orientation: Orientation = { rotation: 0, scaleX: 1, scaleY: 1 }
): NodeDrawing | null {
	const node = prepareNode(name, options, fill, orientation)
	if (!node) {
		return null
	}

	const metrics = (text: string): TextMetrics | undefined => TEXTS[text]
	let ops: PathOp[] | string
	try {
		ops = outlineTexts(node.draw(metrics), TEXTS)
	} catch {
		// an invalid combination of options, or a drawing which depends on the size of an unknown text
		return null
	}
	if (typeof ops === "string") {
		return null
	}
	return {
		ops,
		oriented: node.oriented,
		anchor(anchorName: string) {
			try {
				const point = node.anchor(metrics, anchorName)
				return { x: point.x * PX, y: -point.y * PX }
			} catch {
				return null
			}
		},
	}
}

/** The texts (LaTeX code) in the drawing of a node, also those which are not in the text table */
export function textsOfNode(name: string, options: string[]): string[] {
	const texts = new Set<string>()
	const node = prepareNode(name, options, null, { rotation: 0, scaleX: 1, scaleY: 1 })
	const ops = node?.draw((text) => {
		texts.add(text)
		return { w: 0, h: 0, d: 0 }
	})
	for (const op of ops ?? []) {
		if (op.op === "text") {
			texts.add(op.text)
		}
	}
	return Array.from(texts)
}

type Metrics = (text: string) => TextMetrics | undefined

/** Finds the generated functions of a node and applies its options. Null if it isn't modelled. */
function prepareNode(name: string, options: string[], fill: string | null, orientation: Orientation) {
	let shape = name
	let nodeOptions = options
	if (!(functionName(shape, "draw") in functions)) {
		// a TikZ style for another shape with options, e.g. "GaN hemt"
		const style = OPTIONS.handlers[`/tikz/${name}`]
		if (style?.tikz?.length !== 1 || style.other?.length) {
			return null
		}
		shape = style.tikz[0].replace(/^\/tikz\//, "")
		nodeOptions = [name, ...options]
	}
	if (!(functionName(shape, "draw") in functions)) {
		return null
	}

	const params: Params = {
		...generated.DEFAULTS,
		...(functions[functionName(shape, "defaults")] as Params | undefined),
	}
	for (const list of [documentOptions.package, documentOptions.preset, documentOptions.defaults]) {
		// options which don't belong to the generated shapes are no reason for the fallback here
		applyOptions(params, list, OPTIONS, "/tikz/circuitikz")
	}
	const applied = applyOptions(params, nodeOptions.join(", "), OPTIONS)
	if (applied.unknown.length > 0 || applied.ignored.some((key) => key !== `/tikz/${name}`)) {
		return null
	}
	if (fill !== null) {
		setComponentFill(params, fill)
	}

	shape = applied.shapes[shape] ?? shape
	const draw = functions[functionName(shape, "draw")] as DrawFunction

	const oriented = generated.ORIENTED.has(shape)
	if (oriented) {
		// the linear part of the transformation, y up: scaled, then rotated
		const cos = Math.cos((orientation.rotation * Math.PI) / 180)
		const sin = Math.sin((orientation.rotation * Math.PI) / 180)
		params["outer a"] = cos * orientation.scaleX
		params["outer b"] = sin * orientation.scaleX
		params["outer c"] = -sin * orientation.scaleY
		params["outer d"] = cos * orientation.scaleY
	}

	const anchor = functions[functionName(shape, "anchor")] as AnchorFunction
	const createRuntime = (metrics: Metrics) => {
		const runtime = new Runtime()
		runtime.metrics = metrics
		return runtime
	}
	return {
		oriented,
		draw(metrics: Metrics): Op[] {
			const runtime = createRuntime(metrics)
			draw(runtime, params)
			return runtime.ops
		},
		anchor: (metrics: Metrics, anchorName: string): Point => anchor(createRuntime(metrics), params, anchorName),
	}
}

function functionName(shape: string, kind: string) {
	return `${shape.replace(/[^A-Za-z0-9]/g, "_")}_${kind}`
}
