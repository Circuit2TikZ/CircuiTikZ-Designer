import * as SVG from "@svgdotjs/svg.js"
import { ExportController } from "../internal"
import { type Ellipse, ellipseKind, type EllipseLayout } from "../model/kinds/ellipse"
import { DIRECTIONS } from "../model/directions"
import { pointInsideRect } from "../utils/selectionHelper"
import { BoxComponent, type BoxPoint } from "./boxComponent"

/** The anchors are on the ellipse, the corners of its box have no name */
function pointsOfEllipse(): BoxPoint[] {
	return DIRECTIONS.flatMap(({ name, direction }) => {
		const length = Math.sqrt(direction.x ** 2 + direction.y ** 2) || 1
		const onEllipse = { name, direction: { x: direction.x / length, y: direction.y / length } }
		return length > 1 ? [onEllipse, { name: "", direction }] : [onEllipse]
	})
}

/** An ellipse from `model/kinds/ellipse.ts` on the canvas */
export class EllipseComponent extends BoxComponent<Ellipse, EllipseLayout> {
	public constructor() {
		super(ellipseKind.create(), (canvas) => canvas.ellipse(0, 0), pointsOfEllipse())
		this.displayName = "Ellipse"
	}

	protected createLayout() {
		return ellipseKind.layout(this.data)
	}
	protected createRows(isTaken: (name: string) => boolean) {
		return ellipseKind.rows(this.data, isTaken)
	}

	public flip(horizontal: boolean): void {
		this.move(ellipseKind.flip(this.data, horizontal))
	}

	public copyForPlacement(): EllipseComponent {
		return new EllipseComponent()
	}

	public toTikzString(): string {
		return ellipseKind.tikz(this.data, this.layout, {
			createName: (prefix) => ExportController.instance.createExportID(prefix),
		})
	}

	public requiredTikzLibraries(): string[] {
		return ellipseKind.tikzLibraries(this.data)
	}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		const { rotation, size } = this.data
		const radii = new SVG.Point(size).div(2)
		if (pointInsideRect(this.position, selectionRectangle)) {
			// if the center of the ellipse is inside the rectangle -> done
			return true
		}
		//the corner points of the selection rectangle
		let boxPoints = [
			[selectionRectangle.x, selectionRectangle.y],
			[selectionRectangle.x2, selectionRectangle.y],
			[selectionRectangle.x2, selectionRectangle.y2],
			[selectionRectangle.x, selectionRectangle.y2],
		]

		// apply transformation, which transforms the ellipse into a unit circle at the origin, to the box points -> the box points now describe some rotated parallelogram instead of a rectangle. this essentially transforms the calculation to an easier problem
		const points = boxPoints.map((point) =>
			new SVG.Point(point[0], point[1]).sub(this.position).rotate(-rotation).div(radii)
		)

		for (let index = 0; index < points.length - 1; index++) {
			const A = points[index]
			const B = points[(index + 1) % points.length]

			if (A.absSquared() <= 1 || B.absSquared() <= 1) {
				// at least one corner point of the parallelogram is in the unit circle -> collision
				return true
			}

			// from here: no corner point of the current line segment is in the unit circle -> check if line segement cuts through the unit circle

			const AB = B.sub(A)
			const AC = A.mul(-1)

			// t*AB is the projection of AC onto AB, i.e. the closest point of the line described by A and B to the origin
			const t = AC.dot(AB) / AB.absSquared()

			if (t <= 1 && t >= 0) {
				// the closest point of the line through A and B to the origin lies on the line segment AB -> collision possible
				const P = A.add(AB.mul(t))
				if (P.absSquared() <= 1) {
					// the closest point lies inside the unit circle -> collision
					return true
				}
			}
		}

		return false
	}
}
