// The rounding of the corners follows pgfcorepathprocessing of PGF/TikZ 3.1 (https://github.com/pgf-tikz/pgf).
// PGF: Copyright 2018 by Till Tantau.
// PGF may be distributed and/or modified under the LaTeX Project Public License (1.3c) and/or the GNU General
// Public License. This is NOT the original: the code was translated from TeX to TypeScript and changed.
// Report problems with it to CircuiTikZ-Designer, not to the authors of the original.

import * as SVG from "@svgdotjs/svg.js"

/** where PGF puts the Bezier control points: this fraction of the way from each end of the arc to the corner */
const controlFactor = 0.5522847

export type CornerArc = {
	start: SVG.Point
	control1: SVG.Point
	control2: SVG.Point
	end: SVG.Point
}

export type RoundedPath = {
	/** one arc per rounded corner, in drawing order. For closed paths the arc at the first point comes last */
	arcs: CornerArc[]
	/** converts the path to SVG path data. The ends of an open path can be replaced, e.g. to make room for arrow tips */
	toPathData(startPoint?: SVG.Point, endPoint?: SVG.Point): string
}

/**
 * Same as TikZ's "rounded corners=<inset>" (see \pgfprocessround in pgfcorepathprocessing.code.tex): both segments are
 * cut back by the inset, measured from the corner towards the neighboring corner, and joined by a cubic Bezier.
 * This is deliberately not limited by the segment length: PGF doesn't do it either, so on short segments the path
 * overshoots and loops back, and the canvas has to show the same.
 *
 * @param points the corner points of the path
 * @param inset in the same unit as the points. 0 results in sharp corners
 * @param closed if the path is closed ("-- cycle"), which also rounds the corner at the first point
 */
export function roundedPath(points: SVG.Point[], inset: number, closed: boolean): RoundedPath {
	// zero length segments have no direction
	const corners = points.filter((point, index) => index == 0 || !point.eq(points[index - 1]))
	if (closed && corners.length > 1 && corners[0].eq(corners.at(-1))) {
		corners.pop()
	}

	const arcs: CornerArc[] = []
	if (inset > 0 && corners.length > 2) {
		const firstIndex = 1
		const lastIndex = closed ? corners.length : corners.length - 2
		for (let index = firstIndex; index <= lastIndex; index++) {
			const corner = corners[index % corners.length]
			const cutTowards = (neighbor: SVG.Point) => {
				const segment = neighbor.sub(corner)
				return corner.add(segment.mul(inset / segment.abs()))
			}
			const start = cutTowards(corners[index - 1])
			const end = cutTowards(corners[(index + 1) % corners.length])
			arcs.push({
				start: start,
				control1: start.add(corner.sub(start).mul(controlFactor)),
				control2: end.add(corner.sub(end).mul(controlFactor)),
				end: end,
			})
		}
	}

	const toPathData = (startPoint?: SVG.Point, endPoint?: SVG.Point) => {
		if (corners.length == 0) {
			return ""
		}
		const str = (point: SVG.Point) => point.toSVGPathString()
		const commands: string[] = []
		if (arcs.length == 0) {
			const vertices = corners.slice()
			if (!closed) {
				vertices[0] = startPoint ?? vertices[0]
				vertices[vertices.length - 1] = endPoint ?? vertices.at(-1)
			}
			commands.push("M " + str(vertices[0]), ...vertices.slice(1).map((point) => "L " + str(point)))
		} else {
			// a closed path starts where the arc at the first point ends
			commands.push("M " + str(closed ? arcs.at(-1).end : (startPoint ?? corners[0])))
			for (const arc of arcs) {
				commands.push("L " + str(arc.start))
				commands.push(`C ${str(arc.control1)} ${str(arc.control2)} ${str(arc.end)}`)
			}
			if (!closed) {
				commands.push("L " + str(endPoint ?? corners.at(-1)))
			}
		}
		if (closed) {
			commands.push("Z")
		}
		return commands.join(" ")
	}

	return { arcs, toPathData }
}
