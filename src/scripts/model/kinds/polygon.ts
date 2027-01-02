import { type Component, createId } from "../component.ts"
import { type DataOf, readFeatures, type SavedFields, writeFeatures } from "../feature.ts"
import { fill, fillRows, fillTikz } from "../features/fill.ts"
import { type LabelPlace, nodeLabel, nodeLabelRows, nodeLabelTikz, placeBoxLabel } from "../features/nodeLabel.ts"
import { roundedCorners, roundedCornersRow, roundedCornersTikz } from "../features/roundedCorners.ts"
import { stroke, strokeRows, strokeTikz } from "../features/stroke.ts"
import { corners } from "../geometry/corners.ts"
import { boxOf, middleOfBox, sizeOfBox } from "../geometry/points.ts"
import { roundedPath } from "../geometry/roundedPath.ts"
import type { Box } from "../measure.ts"
import type { Row } from "../rows.ts"
import { buildTikzStringFromPathCommand } from "../tikz.ts"
import { inUnit } from "../values.ts"

// in the order of the save file
const features = [corners, fill, stroke, roundedCorners, nodeLabel] as const

export interface Polygon extends Component, DataOf<typeof features> {
	readonly kind: "polygon"
}

export interface PolygonLayout {
	box: Box
	/** As in the attribute `d` of SVG */
	pathData: string
	label: LabelPlace | null
}

function read(saved: SavedFields): Polygon {
	const { data, unknown } = readFeatures(features, saved, ["type", "selected"])
	return { id: createId(), kind: "polygon", unknown, ...(data as DataOf<typeof features>) }
}

export const polygonKind = {
	read,

	create: (): Polygon => read({ points: [{ x: 0, y: 0 }] }),

	write: (component: Polygon): Record<string, unknown> => ({
		...structuredClone(component.unknown),
		type: "polygon",
		...writeFeatures(features, component),
	}),

	layout(component: Polygon): PolygonLayout {
		const { points, label } = component
		const box = boxOf(points)
		return {
			box,
			pathData: roundedPath(points, inUnit(component.roundedCorners, "px"), true).toPathData(),
			label: label.value === "" ? null : placeBoxLabel(component, middleOfBox(box), sizeOfBox(box)),
		}
	},

	tikz: (component: Polygon, { label }: Pick<PolygonLayout, "label">): string =>
		buildTikzStringFromPathCommand({
			options: [
				...fillTikz(component),
				...strokeTikz(component),
				...roundedCornersTikz(inUnit(component.roundedCorners, "px")),
			],
			coordinates: [...component.points, "cycle"],
			connectors: component.points.map(() => "--"),
			additionalNodes: label ? [nodeLabelTikz(component, label, null)] : [],
		}),

	rows: (component: Polygon): Row<Polygon>[] => [
		...fillRows(component),
		...strokeRows(component),
		roundedCornersRow(component),
		...nodeLabelRows(component),
	],
}
