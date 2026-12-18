import * as generated from "../../generated/ctikz/components.ts"
import { OPTIONS } from "../../generated/ctikz/options.ts"
import { applyOptions, setComponentFill } from "./optstore.ts"
import { Runtime, type Op, type Point } from "./runtime.ts"
import { PX } from "./svg.ts"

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

export interface NodeDrawing {
	ops: Op[]
	/** An anchor relative to the node's origin, in px with y down. Null if the shape doesn't have it. */
	anchor(name: string): Point | null
}

/**
 * Draws a CircuiTikZ node with the generated code. Returns null if the generated code can't draw it (yet), because it
 * draws text or has an option which isn't modelled: such a node has to be drawn with its symbol in symbols.svg.
 *
 * @param name the first TikZ option of the node, e.g. "nmos"
 * @param options the other TikZ options, e.g. "bodydiode"
 * @param fill the fill color, if the node has one
 */
export function drawNode(name: string, options: string[], fill: string | null): NodeDrawing | null {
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
	const draw = functions[functionName(shape, "draw")] as DrawFunction | undefined
	if (!draw) {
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

	const runtime = new Runtime()
	draw(runtime, params)
	if (runtime.texts.length > 0) {
		return null
	}

	const anchor = functions[functionName(shape, "anchor")] as AnchorFunction
	return {
		ops: runtime.ops,
		anchor(anchorName: string) {
			try {
				const point = anchor(new Runtime(), params, anchorName)
				return { x: point.x * PX, y: -point.y * PX }
			} catch {
				return null
			}
		},
	}
}

function functionName(shape: string, kind: string) {
	return `${shape.replace(/[^A-Za-z0-9]/g, "_")}_${kind}`
}
