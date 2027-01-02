import { type Component, createId } from "../component.ts"
import { type DataOf, readFeatures, type SavedFields, writeFeatures } from "../feature.ts"
import { arrowTips, arrowTipsRows, arrowTipsTikz, lineEnd, type PlacedTip, placeTip } from "../features/arrowTips.ts"
import { roundedCorners, roundedCornersRow, roundedCornersTikz } from "../features/roundedCorners.ts"
import { stroke, strokeRows, strokeTikz, strokeWidthOf } from "../features/stroke.ts"
import { boxOf } from "../geometry/points.ts"
import { roundedPath } from "../geometry/roundedPath.ts"
import * as path from "../geometry/segmentPath.ts"
import type { Box } from "../measure.ts"
import type { Row } from "../rows.ts"
import { buildTikzStringFromPathCommand } from "../tikz.ts"
import { formatLength, inUnit, isSamePoint, length, type Vector } from "../values.ts"

// in the order of the save file
const features = [path.segmentPath, stroke, roundedCorners, path.segmentDirections, arrowTips] as const

const TIKZ_LINE_WIDTH = length(0.4, "pt")

/** A line, with or without arrow tips */
export interface Wire extends Component, DataOf<typeof features> {
	readonly kind: "wire"
}

export interface WireLayout {
	/** Around the points of the wire */
	box: Box
	corners: Vector[]
	/** As in the attribute `d` of SVG */
	pathData: string
	startTip: PlacedTip | null
	endTip: PlacedTip | null
}

function read(saved: SavedFields): Wire {
	const { data, unknown } = readFeatures(features, saved, ["type", "selected"])
	return { id: createId(), kind: "wire", unknown, ...(data as DataOf<typeof features>) }
}

export const wireKind = {
	read,

	/** @param endArrow the tip at its end, or "none" */
	create: (endArrow: string): Wire => ({
		// it has the line width of TikZ. In the save file, a missing one is 1 pt, as for the shapes.
		...read({
			points: [
				{ x: 0, y: 0 },
				{ x: 0, y: 0 },
			],
			stroke: { width: formatLength(TIKZ_LINE_WIDTH) },
			endArrow,
		}),
		segments: [],
	}),

	write: (component: Wire): Record<string, unknown> => ({
		...structuredClone(component.unknown),
		type: "wire",
		...writeFeatures(features, component),
	}),

	/** While it is placed, it can have only its start: then there is nothing to draw */
	layout(component: Wire): WireLayout {
		const { startArrow, endArrow } = component
		const corners = path.cornersOf(component)
		const box = boxOf(path.pointsOf(component))
		if (corners.length < 2) {
			return { box, corners, pathData: "", startTip: null, endTip: null }
		}
		const line = roundedPath(corners, inUnit(component.roundedCorners, "px"), false)
		const width = strokeWidthOf(component)
		const widthPt = inUnit(component.stroke.width, "pt")
		const origin = { x: 0, y: 0 }

		// Where the line comes from at its ends. With rounded corners, its first and last straight part are at an arc. If
		// the segment is shorter than the rounding, that part points backward and, just like in TikZ, so does the tip.
		const [start, end] = [corners[0], corners.at(-1)!]
		const [startArc, endArc] = [line.arcs.at(0), line.arcs.at(-1)]
		const beforeStart =
			startArc && !isSamePoint(startArc.start, start) ? startArc.start
			: isSamePoint(corners[1], start) ? (corners.at(2) ?? origin)
			: corners[1]
		const beforeEnd =
			endArc && !isSamePoint(endArc.end, end) ? endArc.end
			: isSamePoint(corners.at(-2)!, end) ? (corners.at(-3) ?? origin)
			: corners.at(-2)!

		// Like in PGF, the line is made shorter after its corners are rounded
		const lineStart = lineEnd(startArrow, start, startArc ? beforeStart : corners[1], widthPt)
		const shortened = [lineStart, ...corners.slice(1)]
		const lineStop = lineEnd(endArrow, end, endArc ? beforeEnd : shortened.at(-2)!, widthPt)
		shortened[shortened.length - 1] = lineStop
		return {
			box,
			corners,
			// without arcs, the shortened ends have to be part of the points themselves
			pathData: startArc ? line.toPathData(lineStart, lineStop) : roundedPath(shortened, 0, false).toPathData(),
			startTip: placeTip(startArrow, start, beforeStart, widthPt, width),
			endTip: placeTip(endArrow, end, beforeEnd, widthPt, width),
		}
	},

	tikz: (component: Wire): string =>
		buildTikzStringFromPathCommand({
			options: [
				...strokeTikz(component),
				...roundedCornersTikz(inUnit(component.roundedCorners, "px")),
				...arrowTipsTikz(component),
			],
			coordinates: path.pointsOf(component),
			connectors: path.connectorsTikz(component),
			additionalNodes: [],
		}),

	rows: (component: Wire): Row<Wire>[] => [
		...strokeRows(component, { width: TIKZ_LINE_WIDTH }),
		roundedCornersRow(component),
		...arrowTipsRows(component),
	],
}
