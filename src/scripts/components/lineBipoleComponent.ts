import * as SVG from "@svgdotjs/svg.js"
import { BipoleComponent, BipoleSaveObject, CanvasController } from "../internal"
import { lineRectIntersection, selectionSize } from "../utils/selectionHelper"

export type LineBipoleSaveObject = BipoleSaveObject & {
	scale?: number
}

/**
 * The base class of short and open: there is only a line between the two points. The scale is for the poles and the
 * arrows of voltages and currents.
 */
export abstract class LineBipoleComponent extends BipoleComponent {
	declare public componentVisualization: SVG.Line
	private selectionLine: SVG.Line
	private dragLine: SVG.Line

	/**
	 * @param stroke how the line is drawn
	 */
	constructor(tikzName: string, displayName: string, stroke: SVG.StrokeData | "none") {
		super(tikzName)
		this.displayName = displayName

		const canvas = CanvasController.instance.canvas
		this.componentVisualization = canvas.line().fill("none")
		if (stroke == "none") {
			this.componentVisualization.stroke("none")
		} else {
			this.componentVisualization.stroke(stroke)
		}
		this.dragLine = canvas.line().fill("none").stroke({ width: selectionSize, color: "transparent" })

		this.selectionElement.remove()
		this.selectionLine = canvas.line().fill("none")
		this.selectionElement = canvas.group().add(this.selectionLine).hide()

		this.visualization.add(this.componentVisualization)
		this.visualization.add(this.dragLine)
		this.visualization.hide()

		this.addInfo()

		this.snappingPoints = this.createEndSnapPoints()
	}

	protected updateSymbol(): void {
		const [start, end] = this.referencePoints
		for (const line of [this.componentVisualization, this.selectionLine, this.dragLine]) {
			line.plot(start.x, start.y, end.x, end.y)
		}
	}

	protected recalculateSelectionVisuals(): void {}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		return lineRectIntersection(this.componentVisualization, selectionRectangle)
	}

	public toJson(): LineBipoleSaveObject {
		const data = super.toJson() as LineBipoleSaveObject
		if (this.scaleProperty.value.value != 1) {
			data.scale = this.scaleProperty.value.value
		}
		return data
	}

	protected applyJson(saveObject: LineBipoleSaveObject): void {
		super.applyJson(saveObject)
		if (saveObject.scale) {
			this.scaleProperty.value = new SVG.Number(saveObject.scale)
		}
	}
}
