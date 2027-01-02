import { toRgb } from "./color.ts"
import * as generated from "../../generated/ctikz/components.ts"
import { OPTIONS, SHAPE_CLASSES } from "../../generated/ctikz/options.ts"
import { TEXTS } from "../../generated/ctikz/texts.ts"
import { applyOptions, setComponentFill, styledShape } from "./optstore.ts"
import { Runtime, type Op, type PathOp, type Point, type TextMetrics } from "./runtime.ts"
import { PX } from "./svg.ts"
import { findText, outlineTexts } from "./texts.ts"

type Params = Record<string, unknown>
type DrawFunction = (rt: Runtime, p: Params) => void
type AnchorFunction = (rt: Runtime, p: Params, name: string) => Point

/** TikZ's default line width (`\pgflinewidth`) in pt */
export const DEFAULT_LINE_WIDTH = 0.4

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
	/** The parameters it was drawn with: the options of the component and of the document by their keys */
	params: Params
	/** The anchors where the leads of a path component end */
	start: string
	end: string
	/**
	 * An anchor relative to the node's origin, in px with y down. Null if the shape doesn't have it. As the `ops`, it is
	 * scaled, but not yet mirrored and rotated.
	 */
	anchor(name: string): Point | null
}

/**
 * Draws a CircuiTikZ node with the generated code. Returns null if the generated code can't draw it, because it draws
 * a text that isn't in the text table, has an option which isn't modelled or an invalid combination of options.
 *
 * @param name the first TikZ option of the node, e.g. "nmos"
 * @param options the other TikZ options, e.g. "bodydiode"
 * @param fill the fill color, if the node has one
 * @param orientation the rotation and the scale of the node. The drawing already has its size, since the lines keep
 *   their width. The caller still has to mirror it (if a scale is negative) and then to rotate it.
 * @param lineWidth `line width` of the node in pt. CircuiTikZ's thicknesses are relative to it.
 */
export function drawNode(
	name: string,
	options: string[],
	fill: string | null,
	orientation: Orientation = UPRIGHT,
	lineWidth = DEFAULT_LINE_WIDTH
): NodeDrawing | null {
	return drawPrepared(prepareNode(name, options, fill, orientation, lineWidth))
}

/** How a path component is placed, see drawPathSymbol */
export interface PathPlacement {
	/** the angle of the path in degrees, counterclockwise */
	direction: number
	mirror: boolean
	invert: boolean
	/** the scale of the component: exported as the key `bipoles/length`, so the lines keep their width */
	scale: number
	voltageConvention: string
	/** `line width` of the path in pt, 0.4 if missing. CircuiTikZ's thicknesses are relative to it. */
	lineWidth?: number
}

/** CircuiTikZ's default of `bipoles/length` (1.4cm) in pt */
const BIPOLE_LENGTH = (1.4 * 72.27) / 2.54

/**
 * Draws the symbol of a path component with the generated code, like drawNode. The origin is the middle of the path.
 *
 * @param name the path style, e.g. "american resistor"
 * @param options the options after it in `to[…]`
 * @param fill the fill color, if the component has one
 */
export function drawPathSymbol(
	name: string,
	options: string[],
	fill: string | null,
	placement: PathPlacement
): NodeDrawing | null {
	return drawPrepared(preparePathSymbol(name, options, fill, placement))
}

/**
 * Draws a pole of a path component, e.g. "ocirc"
 *
 * @param scale the scale of the component
 * @param lineWidth `line width` of the path in pt
 */
export function drawPole(
	name: string,
	fill: string | null,
	scale: number,
	settings = "",
	lineWidth = DEFAULT_LINE_WIDTH
): NodeDrawing | null {
	return drawPrepared(preparePole(name, fill, scale, settings, lineWidth))
}

/** @param settings `\ctikzset` keys of the component, e.g. "nodes width=0.1": its poles use them */
export function preparePole(
	name: string,
	fill: string | null,
	scale: number,
	settings = "",
	lineWidth = DEFAULT_LINE_WIDTH
): PreparedShape | null {
	return prepareShape(name, name, [], "/tikz", fill, UPRIGHT, { ...poleParameters(scale), lineWidth }, settings)
}

/** The arrow tip of voltages and currents. The scale and the line width are the ones of the component. */
export function prepareArrow(scale: number, lineWidth = DEFAULT_LINE_WIDTH, arrowScale?: number): PreparedShape {
	const own: Params = { ...poleParameters(scale), lineWidth }
	// set on the path component, the arrow inherits it
	if (arrowScale !== undefined) {
		own["current arrow scale"] = arrowScale
	}
	return prepareShape("currarrow", "currarrow", [], "/tikz", null, UPRIGHT, own)!
}

const UPRIGHT: Orientation = { rotation: 0, scaleX: 1, scaleY: 1 }
const poleParameters = (scale: number): Params => ({ "bipoles/length": BIPOLE_LENGTH * scale })

/** Throws an error for a color that only the LaTeX document knows, e.g. `seven seg/color on=mycolor` */
function checkColors(op: PathOp) {
	if (op.op !== "use") {
		return
	}
	for (const color of [op.fill, op.stroke]) {
		if (!color.startsWith("var(")) {
			toRgb(color, [0, 0, 0])
		}
	}
}

function drawPrepared(node: PreparedShape | null): NodeDrawing | null {
	if (!node) {
		return null
	}

	const metrics = (text: string): TextMetrics | undefined => findText(TEXTS, text)
	let ops: PathOp[] | string
	try {
		ops = outlineTexts(node.draw(metrics), TEXTS)
		if (typeof ops !== "string") {
			ops.forEach(checkColors)
		}
	} catch {
		// an invalid combination of options, a drawing which depends on the size of an unknown text, or an unknown color
		return null
	}
	// numbers that make no sense together, e.g. a division by 0
	if (typeof ops === "string" || ops.some((op) => "p" in op && !op.p.every(Number.isFinite))) {
		return null
	}
	return {
		ops,
		params: node.params,
		oriented: node.oriented,
		start: node.pathAnchors[0],
		end: node.pathAnchors[1],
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

/** CircuiTikZ's name of the shape that draws a component. Options can select another shape. */
function shapeOf(type: "node" | "path", name: string, options: string[]): string | undefined {
	return prepareUpright(type, name, options)?.shape
}

/**
 * The `\ctikzset` keys which the drawing of a node or a path component reads, e.g. `resistors/scale`: the global
 * defaults that change it. Also the keys of parts which only some options draw, e.g. `diodes/scale` of a transistor's
 * body diode. Empty if the generated code can't draw it.
 */
export function keysRead(type: "node" | "path", name: string, options: string[]): string[] {
	return (generated.READS[shapeOf(type, name, options) ?? ""] ?? []).map((i) => generated.READ_KEYS[i])
}

/**
 * CircuiTikZ's class of a node or a path component, e.g. `transistors` for `nmos`: its keys `<class>/scale`,
 * `<class>/thickness` and `<class>/fill`. Undefined for components without a class (poles, crossings).
 */
export function classOf(type: "node" | "path", name: string, options: string[]): string | undefined {
	return SHAPE_CLASSES[shapeOf(type, name, options) ?? ""]
}

/** The prepared shape of a component which is neither rotated nor scaled */
export function prepareUpright(type: "node" | "path", name: string, options: string[] = []): PreparedShape | null {
	return type === "node" ?
			prepareNode(name, options, null, UPRIGHT)
		:	preparePathSymbol(name, options, null, {
				direction: 0,
				mirror: false,
				invert: false,
				scale: 1,
				voltageConvention: "noold",
			})
}

/** Whether an option changes nothing in the parameters of a prepared shape */
function changesNothing(type: "node" | "path", prepared: PreparedShape, option: string): boolean {
	const params = { ...prepared.params }
	const applied = applyOptions(params, option, OPTIONS, type === "node" ? "/tikz" : "/tikz/circuitikz")
	if (applied.unknown.length > 0 || applied.ignored.length > 0) {
		return false
	}
	const isOwn = (shape: string) => shape === prepared.shape || shape === prepared.kind
	if (Object.entries(applied.shapes).some(([shape, drawn]) => isOwn(shape) && drawn !== prepared.shape)) {
		return false
	}
	return Object.keys(params).every((key) => params[key] === prepared.params[key])
}

/**
 * Whether an option of a component is what it has without it, with the options of the document (package options,
 * style preset, global defaults): for an on/off option whether it is on, for a value whether it is the one in effect.
 * This is what "default" means in the properties panel.
 *
 * @param option e.g. "bodydiode" or "circuitikz/tripoles/european not symbol=circle"
 */
export function isDefaultOption(type: "node" | "path", name: string, option: string): boolean {
	// the panel asks for each option at each redraw, preparing a shape takes a while
	const key = JSON.stringify([type, name, option, documentOptions])
	let result = defaultOptionCache.get(key)
	if (result === undefined) {
		const prepared = prepareUpright(type, name)
		result = prepared !== null && changesNothing(type, prepared, option)
		if (defaultOptionCache.size > 10000) {
			defaultOptionCache.clear()
		}
		defaultOptionCache.set(key, result)
	}
	return result
}

const defaultOptionCache = new Map<string, boolean>()

/**
 * CircuiTikZ's own value of a key for a component, without the style preset and the global defaults, e.g. "triangle"
 * for `tripoles/european not symbol`. Undefined if it can't be found.
 */
export function circuitikzValue(type: "node" | "path", name: string, key: string): string | number | undefined {
	// the document's options are left out for the moment, nothing else runs in between
	const { preset, defaults } = documentOptions
	documentOptions.preset = documentOptions.defaults = ""
	try {
		const prepared = prepareUpright(type, name)
		if (!prepared) {
			return undefined
		}
		const value = prepared.params[key]
		if (typeof value === "string" || typeof value === "number") {
			return value
		}
		// a choice: the value whose handler changes nothing
		const prefix = `/tikz/circuitikz/${key}/`
		return Object.keys(OPTIONS.handlers)
			.filter((handler) => handler.startsWith(prefix))
			.map((handler) => handler.slice(prefix.length))
			.find((value) => changesNothing(type, prepared, `/tikz/circuitikz/${key}=${value}`))
	} finally {
		documentOptions.preset = preset
		documentOptions.defaults = defaults
	}
}

const effectiveCache = new Map<string, Params>()

/** The parameters of a component with the given options and the options of the document, by their keys */
export function effectiveParams(type: "node" | "path", name: string, options: string[]): Params {
	// the panel asks for each number at each redraw
	const key = JSON.stringify([type, name, options, documentOptions])
	let params = effectiveCache.get(key)
	if (!params) {
		params = (prepareUpright(type, name, options) ?? prepareUpright(type, name))?.params ?? {}
		if (effectiveCache.size > 50) {
			effectiveCache.clear()
		}
		effectiveCache.set(key, params)
	}
	return params
}

/** The texts (LaTeX code) in the drawing of a node or a path component, also those which are not in the text table */
export function textsOf(type: "node" | "path", name: string, options: string[]): string[] {
	const texts = new Set<string>()
	const node =
		type === "node" ?
			prepareNode(name, options, null, UPRIGHT)
		:	preparePathSymbol(name, options, null, {
				direction: 0,
				mirror: false,
				invert: false,
				scale: 1,
				voltageConvention: "noold",
			})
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
export function prepareNode(
	name: string,
	options: string[],
	fill: string | null,
	orientation: Orientation,
	lineWidth = DEFAULT_LINE_WIDTH
): PreparedShape | null {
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
	return prepareShape(shape, name, nodeOptions, "/tikz", fill, orientation, { lineWidth })
}

export function preparePathSymbol(
	name: string,
	options: string[],
	fill: string | null,
	{ direction, mirror, invert, scale, voltageConvention, lineWidth = DEFAULT_LINE_WIDTH }: PathPlacement
): PreparedShape | null {
	const style = OPTIONS.handlers[`/tikz/${name}`]
	if (!style?.path) {
		return null
	}
	const prepared = prepareShape(
		portShape(style.path, options),
		name,
		// the style changes the path, so the options after it are relative to /tikz/circuitikz (they are also searched in /tikz)
		[`/tikz/${name}`, ...options],
		"/tikz/circuitikz",
		fill,
		{ rotation: direction, scaleX: invert ? -1 : 1, scaleY: mirror ? -1 : 1 },
		{
			...poleParameters(scale),
			lineWidth,
			"bipole/inverted": invert,
			// the shapes cut off the decimals. The small offset is for the rounding errors of multiples of 45 degrees
			"direction": Math.floor((((direction + 1e-6) % 360) + 360) % 360),
		},
		`voltage dir=${voltageConvention}`
	)
	return prepared && { ...prepared, kind: style.path }
}

/** The shape of an inline gate, e.g. `not port`, in the port style of the document or its own. Other shapes stay. */
function portShape(name: string, options: string[]): string {
	const standard = styledShape(OPTIONS.handlers[`/tikz/${name}`])
	if (!standard) {
		return name
	}
	const params = { ...generated.DEFAULTS }
	return [documentOptions.package, documentOptions.preset, documentOptions.defaults, options.join(", ")].reduce(
		(shape, list) => applyOptions(params, list, OPTIONS, "/tikz/circuitikz").shapes[name] ?? shape,
		standard
	)
}

/** A shape with its parameters, ready to be drawn */
export interface PreparedShape {
	/** the name of its generated functions, without the ending */
	id: string
	/** CircuiTikZ's name of the shape */
	shape: string
	/** `bipole/kind`: the shape as the path style names it, e.g. `not port`, which is a shape of the port style */
	kind: string
	params: Params
	oriented: boolean
	pathAnchors: [string, string]
	draw(metrics: Metrics): Op[]
	anchor(metrics: Metrics, name: string): Point
}

/**
 * @param name the key which selects the shape, it has no other effect
 * @param path where the options are searched first
 * @param own parameters which are not options
 * @param settings options of the whole document
 */
function prepareShape(
	shape: string,
	name: string,
	options: string[],
	path: string,
	fill: string | null,
	orientation: Orientation,
	own: Params,
	settings = ""
): PreparedShape | null {
	if (!(functionName(shape, "draw") in functions)) {
		return null
	}

	const params: Params = {
		...generated.DEFAULTS,
		...(functions[functionName(shape, "defaults")] as Params | undefined),
	}
	// shapes which a style swaps, e.g. `european xnor style=direct` as a global default: the component's own win
	const shapes: Record<string, string> = {}
	for (const list of [documentOptions.package, documentOptions.preset, documentOptions.defaults, settings]) {
		// options which don't belong to the generated shapes are no reason for the fallback here
		Object.assign(shapes, applyOptions(params, list, OPTIONS, "/tikz/circuitikz").shapes)
	}
	const applied = applyOptions(params, options.join(", "), OPTIONS, path)
	if (applied.unknown.length > 0 || applied.ignored.some((key) => key !== `/tikz/${name}`)) {
		return null
	}
	if (fill !== null) {
		setComponentFill(params, fill)
	}

	Object.assign(shapes, applied.shapes)
	shape = shapes[shape] ?? shape
	const draw = functions[functionName(shape, "draw")] as DrawFunction

	Object.assign(params, own)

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
	const [scaleX, scaleY] = [Math.abs(orientation.scaleX), Math.abs(orientation.scaleY)]
	const createRuntime = (metrics: Metrics) => {
		// parts without a thickness of their own (leads, poles) have the plain line width
		const runtime = new Runtime(params.lineWidth as number, scaleX, scaleY)
		runtime.metrics = metrics
		return runtime
	}
	const hasAnchor = (anchorName: string) => {
		try {
			anchor(
				createRuntime(() => ({ w: 0, h: 0, d: 0 })),
				params,
				anchorName
			)
			return true
		} catch {
			return false
		}
	}
	return {
		id: functionName(shape, "").slice(0, -1),
		shape,
		kind: shape,
		params,
		oriented,
		// as in \pgf@circ@bipole@path@base
		pathAnchors: hasAnchor("pathstart") ? ["pathstart", "pathend"] : ["left", "right"],
		draw(metrics: Metrics): Op[] {
			const runtime = createRuntime(metrics)
			draw(runtime, params)
			return runtime.ops
		},
		anchor(metrics: Metrics, anchorName: string): Point {
			const point = anchor(createRuntime(metrics), params, anchorName)
			return { x: point.x * scaleX, y: point.y * scaleY }
		},
	}
}

function functionName(shape: string, kind: string) {
	return `${shape.replace(/[^A-Za-z0-9]/g, "_")}_${kind}`
}
