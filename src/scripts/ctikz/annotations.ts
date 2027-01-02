// Translated from pgfcircvoltage.tex, pgfcirccurrent.tex and pgfcirclabel.tex of CircuiTikZ 1.8.7
// (https://github.com/circuitikz/circuitikz/tree/v1.8.7).
// CircuiTikZ: Copyright 2007-2026 by Massimo Redaelli, 2013-2026 by Stefan Erhardt, 2015-2026 by Stefan Lindner,
// 2018-2026 by Romano Giannetti.
// CircuiTikZ may be distributed and/or modified under the LaTeX Project Public License (1.3c) and/or the GNU General
// Public License. This is NOT the original: the code was translated from TeX to TypeScript and changed.
// Report problems with it to CircuiTikZ-Designer, not to the authors of the original.

// The annotations of a path component (hand-written): voltage, current and label, as CircuiTikZ's pgfcircvoltage.tex,
// pgfcirccurrent.tex and pgfcirclabel.tex place them. Coordinates are in pt with y up, like in PGF.
// tools/ctikz-transpile/dev/annotationcheck.ts compares this with LaTeX.
import { ANNOTATION_SETTINGS, OPTIONS, SHAPE_CLASSES } from "../../generated/ctikz/options.ts"
import { TEXTS } from "../../generated/ctikz/texts.ts"
import {
	DEFAULT_LINE_WIDTH,
	documentOptions,
	preparePathSymbol,
	prepareArrow,
	type PathPlacement,
} from "./nodeDrawing.ts"
import { Runtime, type Op, type Point, type TextMetrics } from "./runtime.ts"

/** The signs of american voltages (`voltage/american plus`, `voltage/american minus`) */
export const SIGNS = { plus: "$+$", minus: "$\\vphantom{+}-$" }

/** The font of the labels in pt: \normalsize and its \baselineskip */
export interface LabelFont {
	size: number
	baselineskip: number
}

/** Where a text goes: the start of its baseline and its rotation in degrees (counterclockwise) */
export interface TextPlacement extends Point {
	rotation: number
}

export interface Annotation {
	ops: Op[]
	label: TextPlacement
}

export interface VoltageAnnotation extends Annotation {
	/** The middle of the arrow. The app has a handle there, and at the ends. */
	middle: Point
	/** Empty for a source, its voltage has no distance from the nodes */
	ends: Point[]
}

export interface VoltageOptions {
	style: "american" | "raised" | "european" | "straight"
	/** the characters after the v of the key, or empty for the default */
	position: "" | "^" | "_"
	direction: "" | ">" | "<"
	/** other keys, e.g. `voltage/shift` or `bipoles/generic/voltage/bump b` */
	settings: Record<string, number>
}

export interface CurrentOptions {
	/** undefined for the default */
	backward?: boolean
	before?: boolean
	below: boolean
	/** `current/distance`, undefined for the global default */
	distance?: number
}

export interface LabelOptions {
	align: "smart" | "rotate" | "straight"
	below: boolean
	/** `label distance` in pt */
	distance: number
}

/** A path component between two points */
export interface PlacedPath {
	/** \tikztostart and \tikztotarget */
	from: Point
	to: Point
	/** where the leads end */
	nodeStart: Point
	nodeEnd: Point
	/** the angle of the path in degrees, 0 ≤ direction < 360 */
	direction: number
	mirror: boolean
	invert: boolean
	scale: number
	/** `line width` of the path in pt */
	lineWidth: number
	/** \pgf@circ@Rlen */
	length: number
	/** \pgf@circ@scaled@Rlen: also with the scale of the class, e.g. `resistors/scale` */
	scaledLength: number
	/** the name of the shape without the ending */
	kind: string
	isVoltage: boolean
	isCurrent: boolean
	/** whether the source has no signs of its own, e.g. a battery */
	signsOutside: boolean
	oldVoltageDirection: boolean
	fixBatteries: boolean
	/** an anchor of the symbol, also an angle */
	anchor(name: string | number): Point
	/** An anchor for other paths: an inverted component turns its angles (`A.30`) only while it is drawn */
	laterAnchor(name: string | number): Point
	/** a numeric key; undefined if the component doesn't have it */
	setting(key: string): number | undefined
}

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y })
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
const radians = (degrees: number) => (degrees * Math.PI) / 180
const polar = (degrees: number, radius: number): Point => ({
	x: radius * Math.cos(radians(degrees)),
	y: radius * Math.sin(radians(degrees)),
})
const rotate = (p: Point, degrees: number): Point => {
	const [c, s] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))]
	return { x: c * p.x - s * p.y, y: s * p.x + c * p.y }
}
const angleOf = (p: Point) => (Math.atan2(p.y, p.x) * 180) / Math.PI
/** `(a) ! factor ! (b)` */
const between = (a: Point, factor: number, b: Point): Point => ({
	x: a.x + factor * (b.x - a.x),
	y: a.y + factor * (b.y - a.y),
})
/** `(a) ! distance ! angle : (b)` with a length as the distance */
const towards = (a: Point, distance: number, b: Point, angle = 0): Point =>
	add(a, polar(angleOf(sub(b, a)) + angle, distance))

/** The small offset is for the rounding errors of multiples of 45 degrees, see preparePathSymbol */
const stripDecimals = (angle: number) => Math.trunc(angle + Math.sign(angle) * 1e-6)

/** placePath for a component which asks repeatedly: keeps the last result until an argument or a global default changes */
export function createPathPlacer(): typeof placePath {
	let lastKey: string
	let last: PlacedPath | null
	return (...args) => {
		const key = JSON.stringify([args, documentOptions.defaults])
		if (key !== lastKey) {
			last = placePath(...args)
			lastKey = key
		}
		return last
	}
}

/**
 * @param name the path style
 * @param options the options after it in `to[…]`
 * @param to the end relative to the start
 * @returns null if the component isn't modelled
 */
export function placePath(
	name: string,
	options: string[],
	to: Point,
	placement: Omit<PathPlacement, "direction">
): PlacedPath | null {
	const direction = (angleOf(to) + 360) % 360
	const { mirror, invert, scale, lineWidth = DEFAULT_LINE_WIDTH } = placement
	const symbol = preparePathSymbol(name, options, null, { ...placement, direction })
	if (!symbol) {
		return null
	}
	const middle = { x: to.x / 2, y: to.y / 2 }
	const anchor = (anchorName: string | number) => {
		const local = symbol.anchor((text) => TEXTS[text], String(anchorName))
		return add(middle, rotate({ x: (invert ? -1 : 1) * local.x, y: (mirror ? -1 : 1) * local.y }, direction))
	}
	const [first, second] = invert ? [...symbol.pathAnchors].reverse() : symbol.pathAnchors
	const { params } = symbol
	const kind = symbol.kind.replace(/shape$/, "")
	const length = params["bipoles/length"] as number
	const classScale = Number(params[`${SHAPE_CLASSES[symbol.shape]}/scale`] ?? 1)
	return {
		from: { x: 0, y: 0 },
		to,
		nodeStart: anchor(first),
		nodeEnd: anchor(second),
		direction,
		mirror,
		invert,
		scale,
		lineWidth,
		length,
		scaledLength: classScale * length,
		kind,
		isVoltage: params["bipole/is voltage"] === true,
		isCurrent: params["bipole/is current"] === true,
		signsOutside: params["bipole/is voltageoutsideofsymbol"] === true,
		oldVoltageDirection: params["voltage dir/RP"] === true,
		fixBatteries: params["voltage dir/RP:pgf@circ@fixbatteries"] === true,
		anchor,
		laterAnchor(anchorName) {
			params["bipole/inverted"] = false
			try {
				return anchor(anchorName)
			} finally {
				params["bipole/inverted"] = invert
			}
		},
		setting: (key) => (params[key] as number | undefined) ?? ANNOTATION_SETTINGS[key],
	}
}

/**
 * The key which changes a setting of the voltage of a component, and its default. Some components have a value of their
 * own, e.g. `bipoles/generic/voltage/bump b`: CircuiTikZ then ignores `voltage/bump b`.
 *
 * @param name the path style
 */
export function voltageSetting(name: string, setting: "bump b" | "distance from node") {
	const kind = OPTIONS.handlers[`/tikz/${name}`]?.path?.replace(/shape$/, "")
	const ownKey = `bipoles/${kind}/voltage/${setting}`
	const key = ownKey in ANNOTATION_SETTINGS ? ownKey : `voltage/${setting}`
	return { key, defaultValue: ANNOTATION_SETTINGS[key] }
}

/**
 * The start of the baseline of a text in a rectangular node, relative to the anchor of the node at the origin.
 *
 * @param anchor a compass direction, "base", "mid", "mid west", "mid east", "center" or an angle
 * @param separation inner plus outer sep
 */
function textInNode(size: TextMetrics, anchor: string | number, separation: number, font: LabelFont): Point {
	const left = -separation
	const right = size.w + separation
	const bottom = -size.d - separation
	const top = size.h + separation
	const center = { x: (left + right) / 2, y: (bottom + top) / 2 }
	if (typeof anchor === "number") {
		const { x, y } = polar(anchor, 1)
		const factor = Math.min(
			Math.abs(x) < 1e-9 ? Infinity : (right - center.x) / Math.abs(x),
			Math.abs(y) < 1e-9 ? Infinity : (top - center.y) / Math.abs(y)
		)
		return { x: -(center.x + factor * x), y: -(center.y + factor * y) }
	}
	const x =
		anchor.includes("west") ? left
		: anchor.includes("east") ? right
		: center.x
	const y =
		anchor.includes("north") ? top
		: anchor.includes("south") ? bottom
		: anchor.startsWith("mid") ? EX / 2 / (10 / font.size)
		: anchor === "base" ? 0
		: center.y
	return { x: -x, y: -y }
}

/** 1ex of Computer Modern at 10pt */
const EX = 4.30554
/** The outer sep of a node on the path: half of the line width */
const outerSep = (path: PlacedPath) => path.lineWidth / 2

/** The anchor of the label of a voltage or current: the side or corner which points to the path */
function labelAnchor(direction: number, below: boolean): string {
	const anchors = ["south", "south east", "east", "north east", "north", "north west", "west", "south west"]
	const angle = stripDecimals(direction)
	const index =
		angle < 5 || angle > 355 ? 0
		: angle < 86 ? 1
		: angle < 95 ? 2
		: angle < 176 ? 3
		: angle < 185 ? 4
		: angle < 266 ? 5
		: angle < 275 ? 6
		: 7
	return anchors[(index + (below ? 4 : 0)) % 8]
}

/** The arrow tip of voltages and currents: a node with the shape `currarrow` */
function drawArrow(path: PlacedPath, at: Point, rotation: number, anchorName: string): Op[] {
	const arrow = prepareArrow(path.scale, path.lineWidth, path.setting("current arrow scale"))
	const tip = rotate(
		arrow.anchor(() => undefined, anchorName),
		rotation
	)
	const ops = arrow.draw(() => undefined)
	for (const op of ops) {
		if ("p" in op) {
			for (let i = 0; i < op.p.length; i += 2) {
				const p = add(at, sub(rotate({ x: op.p[i], y: op.p[i + 1] }, rotation), tip))
				op.p[i] = p.x
				op.p[i + 1] = p.y
			}
		}
	}
	return ops
}

/** Whether a voltage is drawn below the path and backward: the key `v` and its variants */
export function voltageDefaults(path: PlacedPath, options: Pick<VoltageOptions, "position" | "direction">) {
	let below = !path.isVoltage
	let backward = !path.isVoltage && path.oldVoltageDirection
	if (path.isCurrent) {
		if (!path.oldVoltageDirection) {
			// `bipole/current/direction` is still forward here: the key `i` comes later
			below = true
			backward = true
		} else if (path.fixBatteries) {
			below = true
			backward = false
		}
	}
	if (options.position) {
		below = options.position === "_"
	}
	if (options.direction) {
		backward = options.direction === "<"
	}
	return { below, backward }
}

/** \pgf@circ@drawvoltage */
export function drawVoltage(
	path: PlacedPath,
	options: VoltageOptions,
	size: TextMetrics,
	font: LabelFont
): VoltageAnnotation {
	const { below, backward } = voltageDefaults(path, options)
	const isEuropean = options.style === "european" || options.style === "straight"
	const isStraight = options.style === "straight"
	const isRaised = options.style === "raised"
	const isOpen = path.kind === "open"
	let anchor = labelAnchor(path.direction, below)

	const setting = (key: string): number =>
		options.settings[`bipoles/${path.kind}/voltage/${key}`] ??
		path.setting(`bipoles/${path.kind}/voltage/${key}`) ??
		options.settings[`voltage/${key}`] ??
		path.setting(`voltage/${key}`) ??
		0
	const shift = options.settings["voltage/shift"] ?? path.setting("voltage/shift") ?? 0

	// the side in the coordinates of the symbol
	const flipped = path.mirror !== path.invert
	const symbolBelow = below !== flipped
	const side = symbolBelow ? -1 : 1
	// the side on the path, as the turns in the code of CircuiTikZ together with the sign of \distfromline
	const turn = below ? -90 : 90

	const ops: Op[] = []
	const runtime = new Runtime(path.lineWidth)
	// a line belongs to the path of the component: it doesn't get the color of the component, unlike the arrow.
	// The color of an open is the one of the path.
	if (!isOpen) {
		runtime.setStrokeColor("black")
	}
	const sign = (text: string, at: Point, signAnchor: string, separation: number) => {
		const scale = font.size / 10
		const { w, h, d } = TEXTS[text] ?? { w: 0, h: 0, d: 0 }
		const start = textInNode({ w: w * scale, h: h * scale, d: d * scale }, signAnchor, separation, font)
		const m = [scale, 0, 0, scale, at.x + start.x, at.y + start.y]
		ops.push({ op: "text", text, h: "left", v: "base", m, fill: "black", fillOpacity: 1, clip: [] })
	}
	const signs = (from: Point, to: Point, plusAtStart: boolean, signAnchor: string, separation: number) => {
		sign(plusAtStart ? SIGNS.plus : SIGNS.minus, from, signAnchor, separation)
		sign(plusAtStart ? SIGNS.minus : SIGNS.plus, to, signAnchor, separation)
	}

	let vFrom: Point
	let vTo: Point
	let vLabel: Point
	/** a point further along the path, seen from the label */
	let ahead: Point
	let curveMiddle: Point | null = null

	if (path.isVoltage) {
		// \pgf@circ@drawvoltagegenerator
		const center = path.anchor("center")
		const bump = setting("bump a") + 0.5 * shift
		// CircuiTikZ doesn't swap them if the symbol is inverted: the voltage is then inverted too
		vFrom = between(center, bump, path.anchor(side * 120))
		vTo = between(center, bump, path.anchor(side * 60))
		vLabel = between(vFrom, 0.5, vTo)
		ahead = vTo
		if (isEuropean) {
			const [start, end] = backward ? [vTo, vFrom] : [vFrom, vTo]
			runtime.moveto(start.x, start.y)
			runtime.lineto(end.x, end.y)
			runtime.usePath("stroke")
			ops.push(...runtime.ops, ...drawArrow(path, end, angleOf(sub(end, start)), "tip"))
		} else if (path.signsOutside) {
			signs(vFrom, vTo, path.fixBatteries === backward, "center", 0)
		}
	} else {
		// \pgf@circ@drawvoltagegeneric
		const additional = path.setting(`bipoles/${path.kind}/voltage/additional shift`) ?? 0
		let distance = (1 + shift + additional) * setting("distance from line") * path.scaledLength
		if (isOpen && !isEuropean) {
			anchor = "center"
		}
		if (isRaised) {
			anchor = "center"
			distance += Math.sign(distance) * 0.683331 * font.size
		}
		// at least the length of an arrow away from the ends
		const arrow = path.length / (path.setting("current arrow scale") ?? 16)
		const flat = (end: Point, node: Point) =>
			between(towards(end, arrow, node), setting("distance from node"), node)
		const flatFrom = flat(path.from, path.nodeStart)
		const flatTo = flat(path.to, path.nodeEnd)
		const middle = between(flatFrom, 0.5, flatTo)
		const away = polar(path.direction + turn, distance)
		const border = path.anchor(side * 90)

		vFrom = add(flatFrom, away)
		vTo = add(flatTo, away)
		if (isEuropean && isStraight) {
			const offset = add(sub(border, middle), away)
			vFrom = add(flatFrom, offset)
			vTo = add(flatTo, offset)
			vLabel = between(vTo, 0.5, vFrom)
			ahead = vTo
		} else if (isEuropean) {
			const center = path.anchor("center")
			const control = (angle: number) => between(center, setting("bump b"), path.anchor(side * angle))
			// not swapped if the symbol is inverted, like the anchors of sources
			const [first, second] = [control(110), control(70)]
			const controlAway = polar(angleOf(sub(second, first)) + 90, side * (flipped ? -distance : distance))
			const control1 = add(first, controlAway)
			const control2 = add(second, controlAway)
			vLabel = between(control2, 0.5, control1)
			ahead = control2
			if (isOpen) {
				vFrom = flatFrom
				vTo = flatTo
			}
			// of the Bézier curve
			curveMiddle = between(between(vFrom, 0.5, vTo), 0.75, between(control1, 0.5, control2))
			const [start, c1, c2, end] = backward ? [vTo, control2, control1, vFrom] : [vFrom, control1, control2, vTo]
			runtime.moveto(start.x, start.y)
			runtime.curveto(c1.x, c1.y, c2.x, c2.y, end.x, end.y)
			runtime.usePath("stroke")
			ops.push(...runtime.ops, ...drawArrow(path, end, angleOf(sub(end, c2)), "tip"))
		} else {
			vLabel = add(border, away)
			ahead = add(vLabel, sub(middle, flatFrom))
			if (isRaised) {
				vFrom = add(vLabel, sub(flatFrom, middle))
				vTo = add(vLabel, sub(flatTo, middle))
			}
		}
		if (isOpen) {
			vFrom = flatFrom
			vTo = flatTo
		}
		if (isStraight) {
			const [start, end] = backward ? [vTo, vFrom] : [vFrom, vTo]
			runtime.moveto(start.x, start.y)
			runtime.lineto(end.x, end.y)
			runtime.usePath("stroke")
			ops.push(...runtime.ops, ...drawArrow(path, end, angleOf(sub(end, start)), "tip"))
		} else if (!isEuropean) {
			signs(vFrom, vTo, path.oldVoltageDirection === backward, anchor, outerSep(path))
		}
	}

	// move the label depending on the height of the symbol
	const kindDistance = path.setting(
		`bipoles/${path.kind}/voltage/${
			isStraight ? "straight"
			: isEuropean ? "european"
			: "american"
		} label distance`
	)
	// without a value of its own the component uses the global one, e.g. `voltage/european label distance`
	const globalDistance = path.setting(
		`voltage/${
			isStraight ? "straight"
			: isEuropean ? "european"
			: "american"
		} label distance`
	)
	const labelDistance = isRaised && kindDistance !== undefined ? 1.4 : (kindDistance ?? globalDistance ?? 1.4)
	const height = path.setting(`bipoles/${path.kind}/height`) ?? 1
	const labelShift = (labelDistance - (path.isVoltage ? 1.2 : 1.4)) * 0.5 * height * path.scaledLength
	vLabel = towards(vLabel, labelShift, ahead, turn)
	if (isOpen && !isEuropean) {
		vLabel = between(vFrom, 0.5, vTo)
	}
	return {
		ops,
		label: { ...add(vLabel, textInNode(size, anchor, 2 + outerSep(path), font)), rotation: 0 },
		middle: curveMiddle ?? between(vFrom, 0.5, vTo),
		ends: path.isVoltage ? [] : [vFrom, vTo],
	}
}

/** Whether the arrow of a current is backward, before the symbol, and its label below by default: the key `i` */
export function currentDefaults(path: PlacedPath, voltageBackward: boolean) {
	// voltage sources: the current flows out of the plus terminal
	const reversed = path.isVoltage && !path.oldVoltageDirection
	return {
		backward: reversed && !voltageBackward,
		before: reversed && !voltageBackward,
		below: reversed && voltageBackward,
	}
}

/**
 * \pgf@circ@drawcurrent
 *
 * @param voltageBackward the direction of the voltage of the component, which changes the default
 */
export function drawCurrent(
	path: PlacedPath,
	options: CurrentOptions,
	voltageBackward: boolean,
	size: TextMetrics,
	font: LabelFont
): Annotation {
	const defaults = currentDefaults(path, voltageBackward)
	const backward = options.backward ?? defaults.backward
	const before = options.before ?? defaults.before
	const [start, end] =
		path.kind === "short" ? [path.from, path.to]
		: before ? [path.from, path.nodeStart]
		: [path.nodeEnd, path.to]
	const position = between(start, options.distance ?? path.setting("current/distance") ?? 0.5, end)
	const rotation = backward ? stripDecimals(path.direction - 180) : path.direction
	// CircuiTikZ asks for the border of the arrow, but this shape has none: that is its center
	const separation = 0.3333 * font.size + outerSep(path)
	const label = add(position, textInNode(size, labelAnchor(path.direction, options.below), separation, font))
	return { ops: drawArrow(path, position, rotation, "center"), label: { ...label, rotation: 0 } }
}

/** \pgf@circ@drawlabels */
export function placeLabel(path: PlacedPath, options: LabelOptions, size: TextMetrics, font: LabelFont): TextPlacement {
	const { below } = options
	const { direction } = path
	const position = below ? -90 : 90
	// the same side of the path if the symbol is mirrored or inverted
	const border = path.anchor(position + (path.invert ? 180 : 0) + (path.mirror ? 180 : 0))
	const space = 0.75 * EX * (font.size / 10)

	const slope = stripDecimals(direction % 90)
	if (options.align === "rotate" || (options.align === "smart" && slope > 20 && slope < 70)) {
		// parallel to the path, but never upside down
		const angle = Math.round(direction)
		const upsideDown = angle > 90 && angle < 270
		let distance = 1.5 * space + options.distance
		if (below) {
			distance *= 1.5
		}
		if (upsideDown && !below) {
			distance *= 1.5
		}
		const rotation = upsideDown ? stripDecimals(direction - 180) : angle
		const at = add(border, polar(stripDecimals(direction + position), distance))
		const start = rotate(textInNode(size, "mid", 0.3333 * font.size + outerSep(path), font), rotation)
		return { ...add(at, start), rotation }
	}

	// upright: the anchor points to the path
	const distance = space + options.distance
	const angle = (Math.round(direction - 90) + (below ? 180 : 0)) % 360
	let slant = (angle + 90) % 180
	if (slant > 135) {
		slant -= 180
	}
	let anchor: string | number = angle
	let at = border
	if (slant > 84 && slant < 96) {
		anchor = stripDecimals(direction) > 180 === below ? "mid east" : "mid west"
	} else if (slant > -6 && slant < 6) {
		const above = below ? angle > 90 : angle < 90 || angle > 180
		if (above) {
			at = add(border, polar(-angle, distance))
			anchor = "base"
		} else {
			anchor = "north"
		}
	}
	// the label starts with a \strut
	const strut = { w: size.w, h: 0.7 * font.baselineskip, d: 0.3 * font.baselineskip }
	const box = { w: size.w, h: Math.max(size.h, strut.h), d: Math.max(size.d, strut.d) }
	return { ...add(at, textInNode(box, anchor, 0.5 * distance, font)), rotation: 0 }
}
