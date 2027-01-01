// The rounding of the corners follows pgfcorepathprocessing of PGF/TikZ 3.1 (https://github.com/pgf-tikz/pgf).
// PGF: Copyright 2018 by Till Tantau.
// PGF may be distributed and/or modified under the LaTeX Project Public License (1.3c) and/or the GNU General
// Public License. This is NOT the original: the code was translated from TeX to TypeScript and changed.
// Report problems with it to CircuiTikZ-Designer, not to the authors of the original.

import { add, isSamePoint, scaled, sub, type Vector } from "../values.ts"

/** where PGF puts the Bezier control points: this fraction of the way from each end of the arc to the corner */
const controlFactor = 0.5522847

export type CornerArc = {
	start: Vector
	control1: Vector
	control2: Vector
	end: Vector
}

export type RoundedPath = {
	/** one arc per rounded corner, in drawing order. For closed paths the arc at the first point comes last */
	arcs: CornerArc[]
	/** converts the path to SVG path data. The ends of an open path can be replaced, e.g. to make room for arrow tips */
	toPathData(startPoint?: Vector, endPoint?: Vector): string
}

/**
 * Every line is drawn with this, whatever its geometry is: it only needs its corners.
 *
 * Same as TikZ's "rounded corners=<inset>" (see \pgfprocessround in pgfcorepathprocessing.code.tex): both segments are
 * cut back by the inset, measured from the corner towards the neighboring corner, and joined by a cubic Bezier.
 * This is deliberately not limited by the segment length: PGF doesn't do it either, so on short segments the path
 * overshoots and loops back, and the canvas has to show the same.
 *
 * @param points the corner points of the path
 * @param inset in the same unit as the points. 0 results in sharp corners
 * @param closed if the path is closed ("-- cycle"), which also rounds the corner at the first point
 */
export function roundedPath(points: readonly Vector[], inset: number, closed: boolean): RoundedPath {
	// zero length segments have no direction
	const corners = points.filter((point, index) => index === 0 || !isSamePoint(point, points[index - 1]))
	if (closed && corners.length > 1 && isSamePoint(corners[0], corners.at(-1)!)) {
		corners.pop()
	}

	const arcs: CornerArc[] = []
	if (inset > 0 && corners.length > 2) {
		const firstIndex = 1
		const lastIndex = closed ? corners.length : corners.length - 2
		for (let index = firstIndex; index <= lastIndex; index++) {
			const corner = corners[index % corners.length]
			const cutTowards = (neighbor: Vector) => {
				const segment = sub(neighbor, corner)
				return add(corner, scaled(segment, inset / Math.sqrt(segment.x ** 2 + segment.y ** 2)))
			}
			const start = cutTowards(corners[index - 1])
			const end = cutTowards(corners[(index + 1) % corners.length])
			arcs.push({
				start: start,
				control1: add(start, scaled(sub(corner, start), controlFactor)),
				control2: add(end, scaled(sub(corner, end), controlFactor)),
				end: end,
			})
		}
	}

	const toPathData = (startPoint?: Vector, endPoint?: Vector) => {
		if (corners.length === 0) {
			return ""
		}
		const str = ({ x, y }: Vector) => `${x} ${y}`
		const commands: string[] = []
		if (arcs.length === 0) {
			const vertices = corners.slice()
			if (!closed) {
				vertices[0] = startPoint ?? vertices[0]
				vertices[vertices.length - 1] = endPoint ?? vertices.at(-1)!
			}
			commands.push("M " + str(vertices[0]), ...vertices.slice(1).map((point) => "L " + str(point)))
		} else {
			// a closed path starts where the arc at the first point ends
			commands.push("M " + str(closed ? arcs.at(-1)!.end : (startPoint ?? corners[0])))
			for (const arc of arcs) {
				commands.push("L " + str(arc.start))
				commands.push(`C ${str(arc.control1)} ${str(arc.control2)} ${str(arc.end)}`)
			}
			if (!closed) {
				commands.push("L " + str(endPoint ?? corners.at(-1)!))
			}
		}
		if (closed) {
			commands.push("Z")
		}
		return commands.join(" ")
	}

	return { arcs, toPathData }
}
