import { type Color, hexColor } from "../color.ts"
import {
	CENTER,
	closestDirection,
	DEFAULT_DIRECTION,
	type Direction,
	directionEntries,
	directionOfKey,
} from "../directions.ts"
import { compact, type Feature, readChoice, readLength, readObject, readText } from "../feature.ts"
import type { Box } from "../measure.ts"
import { header, MAX_FACTOR, type Row } from "../rows.ts"
import { coloredTikz, type TikzNodeCommand } from "../tikz.ts"
import {
	add,
	formatLength,
	inUnit,
	inverse,
	isSameLength,
	type Length,
	length,
	type Matrix,
	placementMatrix,
	roundTikz,
	scaled,
	stretched,
	sub,
	tikzCoordinate,
	transformed,
	valueLike,
	type Vector,
} from "../values.ts"
import type { NodePlace } from "../geometry/nodePlace.ts"

/** The label beside a node */
export interface NodeLabel {
	/** LaTeX code, with formulas in $ signs. The component has no label if it is empty. */
	readonly value: string
	/** The point of the label that is at the component, or "default": the one towards the component */
	readonly anchor: string
	/** The point of the component where the label is, or "default": the text position of the symbol */
	readonly position: string
	/** Whether `position` turns with the component */
	readonly relativeToComponent: boolean
	/** Between the two points, with the default distance of TikZ */
	readonly distance: Length
	readonly color: Color
}

export interface WithNodeLabel {
	readonly label: NodeLabel
}

const DEFAULT_DISTANCE = length(0.12, "cm")

export const nodeLabel: Feature<WithNodeLabel> = {
	fields: ["label"],
	read(saved) {
		const label = readObject(saved.label, "label")
		const direction = (key: "anchor" | "position") =>
			label?.[key] ? readChoice(label[key], directionEntries, `label.${key}`) : DEFAULT_DIRECTION
		return {
			label: {
				value: label ? readText(label.value, "label.value") : "",
				anchor: direction("anchor"),
				position: direction("position"),
				relativeToComponent: Boolean(label?.relativeToComponent),
				distance: label?.distance ? readLength(label.distance, "label.distance") : DEFAULT_DISTANCE,
				color: label?.color ? hexColor(String(label.color)) : null,
			},
		}
	},
	write({ label: { value, anchor, position, relativeToComponent, distance, color } }) {
		return value === "" ?
				{}
			:	{
					label: compact({
						value,
						anchor,
						position,
						relativeToComponent: relativeToComponent || undefined,
						distance: isSameLength(distance, DEFAULT_DISTANCE) ? undefined : formatLength(distance),
						color: color ?? undefined,
					}),
				}
	},
}

/** What the label needs to know about the drawing of its component, in the coordinates of the drawing */
export interface LabeledBox {
	size: Vector
	/** From the drawing to the canvas */
	matrix: Matrix
	/** Where a label without a position of its own goes */
	textPosition: Vector
	/** The point of a symbol with this name, or null: it is the one of the box then */
	anchor(name: string): Vector | null
}

export interface LabelPlace {
	/** The point of the label */
	anchor: Direction
	/** The point of the component. null is the text position. */
	position: Direction | null
	/** Where both are on the canvas */
	at: Vector
}

export function placeNodeLabel({ label, rotation, scale }: WithNodeLabel & NodePlace, box: LabeledBox): LabelPlace {
	// directions of the component to the ones on the canvas
	const signs = { x: Math.sign(scale.x), y: Math.sign(scale.y) }
	const turn = placementMatrix({ x: 0, y: 0 }, signs, rotation, { x: 0, y: 0 })
	const half = scaled(box.size, 0.5)

	let position: Direction | null = null
	let direction: Vector
	let at: Vector
	if (label.position === DEFAULT_DIRECTION) {
		at = box.textPosition
		const fromMiddle = sub(box.textPosition, half)
		// a box without a width or height has no directions
		direction =
			half.x > 0 && half.y > 0 ?
				closestDirection({ x: fromMiddle.x / half.x, y: fromMiddle.y / half.y }).direction
			:	CENTER.direction
	} else {
		const chosen = directionOfKey(label.position)
		position = label.relativeToComponent ? chosen : closestDirection(transformed(chosen.direction, inverse(turn)))
		direction = position.direction
		// The anchor of the symbol, e.g. "east" of a transistor is at its body. The box also has the leads.
		at = box.anchor(position.name) ?? add(half, stretched(direction, half))
	}
	const anchor =
		label.anchor === DEFAULT_DIRECTION ?
			closestDirection(transformed(scaled(direction, -1), turn))
		:	directionOfKey(label.anchor)
	return { anchor, position, at: transformed(at, box.matrix) }
}

/**
 * Places the label of something without anchors of its own at the box around it, which isn't turned
 *
 * @param middle of the box
 */
export function placeBoxLabel({ label }: WithNodeLabel, middle: Vector, size: Vector): LabelPlace {
	const position = label.position === DEFAULT_DIRECTION ? null : directionOfKey(label.position)
	const { direction } = position ?? CENTER
	return {
		anchor:
			label.anchor === DEFAULT_DIRECTION ? closestDirection(scaled(direction, -1)) : directionOfKey(label.anchor),
		position,
		at: add(middle, stretched(scaled(size, 0.5), direction)),
	}
}

/**
 * How far the label has to be moved
 *
 * @param bounds of the text where it is now
 */
export function offsetOfLabel({ label }: WithNodeLabel, { anchor, at }: LabelPlace, { min, max }: Box): Vector {
	const { direction } = anchor
	const point = add(stretched(scaled(add(direction, { x: 1, y: 1 }), 0.5), sub(max, min)), min)
	return sub(at, add(point, scaled(direction, inUnit(label.distance, "px"))))
}

/** @param name of the component in the TikZ code. The label is at the point itself if it has none. */
export function nodeLabelTikz(
	{ label }: WithNodeLabel,
	{ anchor, position, at }: LabelPlace,
	name: string | null
): TikzNodeCommand {
	const reference = name === null ? tikzCoordinate(at) : `${name}.${position?.name ?? "text"}`
	const distance = inUnit(label.distance, "cm") - inUnit(DEFAULT_DISTANCE, "cm")
	const shift = scaled(anchor.direction, -distance)
	const shifts = [
		...(shift.x !== 0 ? [`xshift=${roundTikz(shift.x)}cm`] : []),
		...(shift.y !== 0 ? [`yshift=${roundTikz(-shift.y)}cm`] : []),
	]
	return {
		position: `(${shifts.length > 0 ? `[${shifts.join(", ")}]` : ""}${reference})`,
		options: [`anchor=${anchor.name}`],
		content: coloredTikz(label.value, label.color),
		additionalNodes: [],
	}
}

export function nodeLabelRows({ label }: WithNodeLabel): Row<WithNodeLabel>[] {
	const change = (values: Partial<NodeLabel>) => ({ label: { ...label, ...values } })
	return [
		header("label", "Label", "label:header"),
		{
			type: "labelText",
			id: "label:label",
			category: "label",
			label: "Label",
			value: label.value,
			set: (value) => change({ value }),
		},
		{
			type: "choice",
			id: "label:relative",
			category: "label",
			label: "Relative to",
			value: label.relativeToComponent ? "component" : "canvas",
			standard: "canvas",
			entries: [
				{ key: "canvas", name: "Canvas" },
				{ key: "component", name: "Component" },
			],
			set: (key) => change({ relativeToComponent: key === "component" }),
		},
		{
			type: "choice",
			id: "label:anchor",
			category: "label",
			label: "Anchor",
			value: label.anchor,
			standard: DEFAULT_DIRECTION,
			entries: directionEntries,
			set: (anchor) => change({ anchor }),
		},
		{
			type: "choice",
			id: "label:position",
			category: "label",
			label: "Position",
			value: label.position,
			standard: DEFAULT_DIRECTION,
			entries: directionEntries,
			set: (position) => change({ position }),
		},
		{
			type: "number",
			id: "label:gap",
			category: "label",
			label: "Gap",
			value: label.distance.value,
			standard: valueLike(DEFAULT_DISTANCE, label.distance),
			unit: label.distance.unit,
			slider: { min: -0.5, max: 1, step: 0.01 },
			typed: { min: -MAX_FACTOR, max: MAX_FACTOR },
			set: (value) => change({ distance: { ...label.distance, value } }),
		},
		{
			type: "color",
			id: "label:color",
			category: "label",
			label: "Color",
			value: label.color,
			set: (color) => change({ color: color && hexColor(color) }),
		},
	]
}
