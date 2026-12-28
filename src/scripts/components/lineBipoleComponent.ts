import * as SVG from "@svgdotjs/svg.js"
import {
	BipoleComponent,
	CanvasController,
	CircuitikzTo,
	LineWidthable,
	Nameable,
	SymbolColorable,
	TikzPathCommand,
} from "../internal"
import { PX } from "../ctikz/svg"
import { lineRectIntersection, selectionSize } from "../utils/selectionHelper"

/**
 * The base class of short and open: there is only a line between the two points. The scale is for the poles and the
 * arrows of voltages and currents.
 */
export abstract class LineBipoleComponent extends Nameable(LineWidthable(SymbolColorable(BipoleComponent))) {
	/** The subclasses by their path style, to create them from a save file */
	public static readonly byId = new Map<string, new () => LineBipoleComponent>()

	declare public componentVisualization: SVG.Line
	private selectionLine: SVG.Line
	private dragLine: SVG.Line

	/**
	 * @param stroke the color of the line
	 */
	constructor(tikzName: string, displayName: string, stroke: string) {
		super(tikzName)
		this.displayName = displayName

		const canvas = CanvasController.instance.canvas
		this.componentVisualization = canvas.line().fill("none").stroke({ color: stroke })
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

	protected placement() {
		return { ...super.placement(), lineWidth: this.lineWidth }
	}

	protected coloredElements(): SVG.Element[] {
		return this.poleElements
	}

	protected updatePoles() {
		super.updatePoles()
		this.updateSymbolColors()
	}

	public updateTheme() {
		super.updateTheme()
		this.updateSymbolColors()
	}

	protected updateSymbol(): void {
		this.componentVisualization.stroke({ width: this.lineWidth * PX })
		const [start, end] = this.referencePoints
		for (const line of [this.componentVisualization, this.selectionLine, this.dragLine]) {
			line.plot(start.x, start.y, end.x, end.y)
		}
	}

	protected recalculateSelectionVisuals(): void {}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		return lineRectIntersection(this.componentVisualization, selectionRectangle)
	}

	protected buildTikzCommand(command: TikzPathCommand): void {
		super.buildTikzCommand(command)
		// on the path: in `to[…]`, only the poles and the arrow tips would get the color, not the line
		command.options.push(...this.symbolColorTikzOptions("draw"))
	}

	protected buildTikzAnnotations(to: CircuitikzTo): void {
		to.name = this.name.value
		super.buildTikzAnnotations(to)
	}
}
