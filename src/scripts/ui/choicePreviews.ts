/** What the entries of a dropdown look like, drawn with the same code as the canvas */

import * as SVG from "@svgdotjs/svg.js"
import { LIBRARY } from "../../generated/ctikz/library"
import { TEXTS } from "../../generated/ctikz/texts"
import { createSymbol } from "../commands/place"
import { drawPole } from "../ctikz/nodeDrawing"
import type { PathOp } from "../ctikz/runtime"
import { PX } from "../ctikz/svg"
import { outlineTexts } from "../ctikz/texts"
import type { Editor } from "../editor/editor"
import { defaultStroke } from "../model/color"
import { DEFAULT_DIRECTION, directionOfKey } from "../model/directions"
import { lineEnd, placeTip } from "../model/features/arrowTips"
import { strokeStyles } from "../model/features/stroke"
import type { WithVoltage } from "../model/features/voltage"
import { type AnyComponent, symbolOf } from "../model/kinds/components"
import { type PathSymbol, pathSymbolKind, type PathSymbolLayout } from "../model/kinds/pathSymbol"
import type { RowOf } from "./panel/inputs/input"
import type { DefaultField } from "./dialogs/globalDefaults"
import type { OptionValue } from "../save/legacyOptions"
import { createThumbnail, drawThumbnail, svgOf } from "./thumbnail"

/** Options that only have an effect together with another one, by their key. The pictures are drawn with both. */
const NEEDED_OPTIONS: Record<string, string> = { upper: "oo upper winding=0.7" }

/** Null for an entry that has no look of its own, e.g. "none" */
export type Preview<Key = string> = (key: Key) => SVG.Svg | null

/**
 * The previews of a row in the panel
 *
 * @param component the one that the row belongs to
 * @returns null if the row changes nothing that can be shown in a small picture
 */
export function previewOfRow(editor: Editor, component: AnyComponent, row: RowOf<"choice">): Preview | null {
	const { id } = row
	const changed = (key: string) => {
		const other = { ...component, ...row.set(key) } as AnyComponent
		if (other.kind !== "path" || !("options" in other)) return other
		const { options } = other
		const needed = Object.values(options.choices).flatMap((name) => NEEDED_OPTIONS[name.split("=")[0]] ?? [])
		const switches = { ...options.switches, ...Object.fromEntries(needed.map((name) => [name, true])) }
		return { ...other, options: { ...options, switches } }
	}
	if (id === "options:poles_start") return (key) => poleAt(key, 1)
	if (id === "options:poles_end") return (key) => poleAt(key, -1)
	if (id === "arrows:start") return (key) => arrowTip(key, -1)
	if (id === "arrows:end") return (key) => arrowTip(key, 1)
	if (id === "stroke:style") return lineStyle
	if (id === "label:anchor") return anchorOfLabel
	if (id === "label:position") return positionOfLabel
	if (id.startsWith("options:enum_")) {
		return (key) => {
			const other = changed(key)
			if (other.kind === "node") return svgOf([{ ops: editor.layouts.try(other).drawing.ops }])
			if (other.kind !== "path") return null
			const layout = editor.layouts.try(other)
			return "drawing" in layout ? svgOf([{ ops: layout.drawing.ops }]) : null
		}
	}
	if (id === "voltage:style" || id === "voltage:direction") {
		return (key) => {
			const other = changed(key)
			if (other.kind !== "path") return null
			const layout = editor.layouts.try({ ...other, points: LYING })
			return "drawing" in layout ? voltageOf(other as PathSymbol, layout) : null
		}
	}
	return null
}

/** The previews of a global default. Null if it has none. */
export function previewOfDefault(editor: Editor, field: DefaultField): Preview<OptionValue> | null {
	if (field.type !== "choice") return null
	const { sample, key } = field
	if (sample) {
		// as in `to[…]`, or as an option of a node
		const prefix = sample.type === "node" ? "circuitikz/" : ""
		const optionsOf = (value: OptionValue) => [
			...(key in NEEDED_OPTIONS ? [NEEDED_OPTIONS[key]] : []),
			`${prefix}${key}=${value}`,
		]
		const pictureOf = (value: OptionValue) => {
			const picture = createThumbnail(sample, optionsOf(value))
			return key === "logic ports origin" ? withOrigin(picture) : picture
		}
		// some values can only be seen together with other options
		const looks = [...field.values.keys()].map((value) => JSON.stringify(drawThumbnail(sample, optionsOf(value))))
		if (new Set(looks).size === 1) return null
		// with the same part of the canvas in all pictures: some values only change the size or the place
		let frame: SVG.Box | null = null
		return (value) => {
			frame ??= [...field.values.keys()].map((each) => pictureOf(each).viewbox()).reduce((a, b) => a.merge(b))
			return pictureOf(value).viewbox(frame)
		}
	}
	if (key !== "voltage") return null
	return (value) => {
		const resistor = createSymbol(LIBRARY.find(({ id }) => id === "american resistor")) as PathSymbol & WithVoltage
		const voltage = { ...resistor.voltage, label: "v", style: String(value) }
		const component = { ...resistor, points: LYING, voltage }
		const layout = pathSymbolKind(symbolOf(component)).layout(component, editor.surroundings)
		return voltageOf(component, layout)
	}
}

/** Marks the point at which a node is placed */
function withOrigin(svg: SVG.Svg): SVG.Svg {
	svg.circle(9).center(0, 0).fill("var(--primary)")
	return svg
}

/** The points of a path component in a picture, 2 cm apart */
const LYING: PathSymbol["points"] = [
	{ x: 0, y: 0 },
	{ x: (2 * 96) / 2.54, y: 0 },
]

/** A path component between the points above with the arrow or the signs of its voltage */
function voltageOf({ mirror, invert }: PathSymbol, { drawing, voltage }: PathSymbolLayout): SVG.Svg {
	const at = { x: LYING[1].x / 2, y: 0 }
	const parts = [{ ops: drawing.ops, at, isMirrored: mirror, isInverted: invert }]
	const ops = voltage ? outlineTexts(voltage.ops, TEXTS) : []
	return svgOf(typeof ops === "string" ? parts : [...parts, { ops: ops as PathOp[], at: { x: 0, y: 0 } }])
}

/** How far the lines in the small pictures go, in px */
const LENGTH = 24

const line = (svg: SVG.Svg, from: number, to: number) =>
	svg.line(from, 0, to, 0).stroke({ color: defaultStroke, width: 0.4 * PX })

/** @param side where the line goes: 1 to the right, -1 to the left */
function poleAt(name: string, side: 1 | -1): SVG.Svg | null {
	const drawing = name === "none" ? null : drawPole(name, null, 1, "")
	if (!drawing) return null
	const svg = svgOf([{ ops: drawing.ops }])
	// it is enlarged, with its lines
	svg.find("[vector-effect]").forEach((element) => element.attr("vector-effect", null))
	line(svg, 0, side * LENGTH).back()
	return svg.viewbox(side === 1 ? -5 : -LENGTH, -6, LENGTH + 5, 12)
}

/** @param side where the tip is */
function arrowTip(key: string, side: 1 | -1): SVG.Svg | null {
	const [at, from] = [
		{ x: (side * LENGTH) / 2, y: 0 },
		{ x: (-side * LENGTH) / 2, y: 0 },
	]
	const width = 0.8
	const tip = placeTip(key, at, from, width, width * PX)
	if (!tip) return null
	const svg = new SVG.Svg()
	svg.line(from.x, 0, lineEnd(key, at, from, width).x, 0).stroke({ color: defaultStroke, width: width * PX })
	const { rotation, scale, origin, strokeWidth } = tip
	const group = svg.group().fill(defaultStroke).stroke({ color: defaultStroke, width: strokeWidth })
	const placed = `translate(${at.x} 0) rotate(${rotation}) scale(${scale}) translate(${origin.x} ${origin.y})`
	group.attr("transform", placed)
	group.node.append(...[...document.getElementById(key).children].map((child) => child.cloneNode(true)))
	return svg.viewbox(-LENGTH / 2 - 2, -6, LENGTH + 4, 12)
}

function lineStyle(key: string): SVG.Svg {
	const width = 1.5
	const { dasharray } = strokeStyles.find((style) => style.key === key)
	const svg = new SVG.Svg()
	svg.line(0, 0, 40, 0).stroke({
		color: defaultStroke,
		width,
		dasharray: dasharray.map((factor) => factor * width).join(" "),
	})
	return svg.viewbox(0, -8, 40, 16)
}

/** A box with a dot */
function dotAtBox([width, height]: [number, number], dot: { x: number; y: number }): SVG.Svg {
	const svg = new SVG.Svg()
	svg.rect(width, height).center(0, 0).fill("none").stroke({ color: defaultStroke, width: 1, opacity: 0.6 })
	svg.circle(5).center(dot.x, dot.y).fill("var(--primary)")
	return svg.viewbox(-18, -12, 36, 24)
}

/** The point of the label that is placed */
function anchorOfLabel(key: string): SVG.Svg | null {
	if (key === DEFAULT_DIRECTION) return null
	const { x, y } = directionOfKey(key).direction
	return dotAtBox([24, 14], { x: x * 12, y: y * 7 })
}

/** Where the label is beside the component */
function positionOfLabel(key: string): SVG.Svg | null {
	if (key === DEFAULT_DIRECTION) return null
	const { x, y } = directionOfKey(key).direction
	return dotAtBox([14, 10], { x: x * 12, y: y * 9 })
}
