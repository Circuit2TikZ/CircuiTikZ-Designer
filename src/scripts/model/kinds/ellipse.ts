import { type Component, createId } from "../component.ts"
import { type DataOf, type Feature, readFeatures, type SavedFields, writeFeatures } from "../feature.ts"
import { fill, fillRows, fillTikz } from "../features/fill.ts"
import { nameRows, tikzName } from "../features/name.ts"
import { type LabelPlace, nodeLabel, nodeLabelRows, nodeLabelTikz, placeNodeLabel } from "../features/nodeLabel.ts"
import { stroke, strokeRows, strokeTikz, strokeWidthOf } from "../features/stroke.ts"
import { flipSymmetric, matrixOf, nodePlace, nodePlaceTikz } from "../geometry/nodePlace.ts"
import { innerSize, shapeSize, sizeTikz, type WithSize } from "../geometry/size.ts"
import type { Row } from "../rows.ts"
import { buildTikzStringFromNodeCommand, type TikzContext } from "../tikz.ts"
import { type Matrix, scaled, type Vector } from "../values.ts"

/** Unlike the one of a rectangle, its size was always saved without rounding it */
const exactSize: Feature<WithSize> = { ...shapeSize, write: ({ size }) => ({ size: { ...size } }) }

// in the order of the save file
const features = [tikzName, nodeLabel, nodePlace, fill, stroke, exactSize] as const

/** An ellipse or a circle */
export interface Ellipse extends Component, DataOf<typeof features> {
	readonly kind: "ellipse"
}

export interface EllipseLayout {
	/** From the coordinates of its box, which starts at (0,0), to the canvas */
	matrix: Matrix
	body: { size: Vector }
	label: LabelPlace | null
}

/** TikZ has a shape of its own for it, which needs no library */
const isCircle = ({ size }: Ellipse) => Math.abs(size.x - size.y) < 1e-5

function read(saved: SavedFields): Ellipse {
	const { data, unknown } = readFeatures(features, saved, ["type", "selected"])
	return { id: createId(), kind: "ellipse", unknown, ...(data as DataOf<typeof features>) }
}

export const ellipseKind = {
	read,

	create: (): Ellipse => read({ position: { x: 0, y: 0 }, size: { x: 0, y: 0 } }),

	write: (component: Ellipse): Record<string, unknown> => ({
		...structuredClone(component.unknown),
		type: "ellipse",
		...writeFeatures(features, component),
	}),

	flip: (component: Ellipse, horizontal: boolean): Partial<Ellipse> => flipSymmetric(component, horizontal),

	layout(component: Ellipse): EllipseLayout {
		const { size } = component
		const half = scaled(size, 0.5)
		const matrix = matrixOf(component, half)
		return {
			matrix,
			body: { size: innerSize(component, strokeWidthOf(component)) },
			label:
				component.label.value === "" ?
					null
				:	placeNodeLabel(component, { size, matrix, textPosition: half, anchor: () => null }),
		}
	},

	tikz(component: Ellipse, { label }: EllipseLayout, context: TikzContext): string {
		const name = component.name || (label ? context.createName("N") : "")
		const { width, height } = sizeTikz(component, strokeWidthOf(component))
		return buildTikzStringFromNodeCommand({
			options: [
				isCircle(component) ? "shape=circle" : "shape=ellipse",
				...nodePlaceTikz(component),
				...fillTikz(component),
				...strokeTikz(component),
				width,
				...(isCircle(component) ? [] : [height]),
			],
			name,
			position: component.position,
			additionalNodes: label ? [nodeLabelTikz(component, label, name)] : [],
		})
	},

	tikzLibraries: (component: Ellipse): string[] => (isCircle(component) ? [] : ["shapes.geometric"]),

	/** @param isTaken whether another component has a name */
	rows: (component: Ellipse, isTaken: (name: string) => boolean): Row<Ellipse>[] => [
		...nameRows(component, isTaken),
		...nodeLabelRows(component),
		...fillRows(component),
		...strokeRows(component),
	],
}
