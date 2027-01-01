import { type Component, createId } from "../component.ts"
import { type DataOf, readFeatures, type SavedFields, writeFeatures } from "../feature.ts"
import { fill, fillRows, fillTikz } from "../features/fill.ts"
import { nameRows, tikzName } from "../features/name.ts"
import { type LabelPlace, nodeLabel, nodeLabelRows, nodeLabelTikz, placeNodeLabel } from "../features/nodeLabel.ts"
import { matrixOf, nodePlace, nodePlaceTikz } from "../geometry/nodePlace.ts"
import { roundedCorners, roundedCornersRow, roundedCornersTikz } from "../features/roundedCorners.ts"
import { shapeSize } from "../geometry/size.ts"
import { stroke, strokeRows, strokeTikz, strokeWidthOf } from "../features/stroke.ts"
import { rectangleText, textRows, textTikz } from "../features/text.ts"
import type { Row } from "../rows.ts"
import { buildTikzStringFromNodeCommand, type TikzContext } from "../tikz.ts"
import { inUnit, length, type Matrix, normalizedAngle, roundTikz, scaled, sub, type Vector } from "../values.ts"

// in the order of the save file
const features = [tikzName, nodeLabel, nodePlace, fill, stroke, shapeSize, roundedCorners, rectangleText] as const

/** A rectangle, with or without a text. A text on the canvas is a rectangle without an outline. */
export interface Rectangle extends Component, DataOf<typeof features> {
	readonly kind: "rect"
}

export interface RectangleLayout {
	/** From the coordinates of the rectangle, which starts at (0,0), to the canvas */
	matrix: Matrix
	/** What is drawn: TikZ and SVG draw half of the outline outside of it */
	body: { size: Vector; radius: number }
	/** The area of the text on the canvas, before the rectangle is turned */
	textBox: { position: Vector; size: Vector }
	label: LabelPlace | null
}

function read(saved: SavedFields): Rectangle {
	const { data, unknown } = readFeatures(features, saved, ["type", "selected"])
	return { id: createId(), kind: "rect", unknown, ...(data as DataOf<typeof features>) }
}

/** The rectangle inside of the outline */
function bodyOf(component: Rectangle): RectangleLayout["body"] {
	const { size, roundedCorners } = component
	const outline = strokeWidthOf(component)
	// With a larger radius, TikZ draws a distorted shape. The value stays as it is, for when it is larger again.
	const largest = (Math.min(size.x, size.y) - outline) / 2
	return {
		size: { x: Math.max(0, size.x - outline), y: Math.max(0, size.y - outline) },
		radius: Math.max(0, Math.min(inUnit(roundedCorners, "px"), largest)),
	}
}

export const rectangleKind = {
	read,

	/** @param asText whether it gets a text and no outline, see `finish` */
	create: (asText: boolean): Rectangle =>
		read({
			position: { x: 0, y: 0 },
			size: { x: 0, y: 0 },
			// the outline is only visible while it is placed
			...(asText && { stroke: { style: "dotted" }, text: { text: "", showPlaceholderText: true } }),
		}),

	/** What changes when a new one got its place */
	finish: (component: Rectangle): Partial<Rectangle> =>
		component.text.placeholder ? { stroke: { ...component.stroke, opacity: 0, style: "solid" } } : {},

	write: (component: Rectangle): Record<string, unknown> => ({
		...structuredClone(component.unknown),
		type: "rect",
		...writeFeatures(features, component),
	}),

	/** It is symmetric, so a flip only turns it */
	flip: ({ rotation }: Rectangle, horizontal: boolean): Partial<Rectangle> => ({
		rotation: normalizedAngle((horizontal ? 0 : 180) - rotation),
	}),

	layout(component: Rectangle): RectangleLayout {
		const { size, position, text } = component
		const half = scaled(size, 0.5)
		const matrix = matrixOf(component, half)
		const outline = strokeWidthOf(component)
		const innerSep = inUnit(text.innerSep, "px")
		const textSize = {
			x: Math.max(0, size.x - outline * 2 - 2 * innerSep),
			y: Math.max(0, size.y - outline * 2 - 2 * innerSep),
		}
		return {
			matrix,
			body: bodyOf(component),
			textBox: { position: sub(position, scaled(textSize, 0.5)), size: textSize },
			label:
				component.label.value === "" ?
					null
				:	placeNodeLabel(component, { size, matrix, textPosition: half, anchor: () => null }),
		}
	},

	tikz(component: Rectangle, { label, body }: RectangleLayout, context: TikzContext): string {
		const name = component.name || (label ? context.createName("N") : "")
		const outline = strokeWidthOf(component)
		const inCm = (size: number) => `${roundTikz(inUnit(length(size - outline, "px"), "cm"))}cm`
		return buildTikzStringFromNodeCommand({
			options: [
				"shape=rectangle",
				...nodePlaceTikz(component),
				...fillTikz(component),
				...strokeTikz(component),
				...roundedCornersTikz(body.radius),
				`minimum width=${inCm(component.size.x)}`,
				`minimum height=${inCm(component.size.y)}`,
			],
			name,
			position: component.position,
			additionalNodes: [
				...(label ? [nodeLabelTikz(component, label, name)] : []),
				...textTikz(component, component, component.stroke.width),
			],
		})
	},

	/** @param isTaken whether another component has a name */
	rows: (component: Rectangle, isTaken: (name: string) => boolean): Row<Rectangle>[] => [
		...nameRows(component, isTaken),
		...nodeLabelRows(component),
		...fillRows(component),
		...strokeRows(component),
		roundedCornersRow(component),
		...textRows(component),
	],
}
