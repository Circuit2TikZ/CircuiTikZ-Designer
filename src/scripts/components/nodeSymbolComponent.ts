import * as SVG from "@svgdotjs/svg.js"
import { CanvasController, defaultStroke, SnapPoint, type SnappingInfo } from "../internal"
import type { LibraryComponent } from "../ctikz/library"
import { rotateBy } from "../model/geometry/nodePlace"
import { takeDrawn } from "../model/kinds/components"
import { type NodeSymbol, nodeSymbolKind, type NodeSymbolKind, type NodeSymbolLayout } from "../model/kinds/nodeSymbol"
import { selectedBoxWidth } from "../utils/selectionHelper"
import { createDrawingIdPrefix, renderDrawing, setColorVariable } from "../utils/symbolDrawing"
import { ModelComponent } from "./modelComponent"
import { NodeLabelElement } from "./nodeLabelElement"

/** A node symbol from `model/kinds/nodeSymbol.ts` on the canvas */
export class NodeSymbolComponent extends ModelComponent<NodeSymbol> {
	private readonly kind: NodeSymbolKind
	private layout: NodeSymbolLayout
	private matrix: SVG.Matrix
	private readonly label = new NodeLabelElement(this.visualization)
	private readonly idPrefix = createDrawingIdPrefix()

	constructor(symbol: LibraryComponent, data: NodeSymbol) {
		super()
		this.kind = nodeSymbolKind(symbol)
		this.displayName = symbol.name
		this.data = data
		this.componentVisualization = CanvasController.instance.canvas.group()
		this.visualization.add(this.componentVisualization)
		this.dragElement = this.componentVisualization
		this.redraw()
	}

	protected createRows(isTaken: (name: string) => boolean) {
		return this.kind.rows(this.data, this.layout, isTaken)
	}
	/** From the coordinates of the drawing to world coordinates */
	public getTransformMatrix(): SVG.Matrix {
		return this.matrix
	}

	protected redraw(): void {
		const previous = this.layout
		const layout = this.kind.layout(this.data, previous ?? takeDrawn(this.data))
		this.layout = layout
		this.matrix = new SVG.Matrix(layout.matrix)
		this.position = new SVG.Point(this.data.position)
		const { mid, size } = layout.geometry
		const box = new SVG.Box(0, 0, size.x, size.y)

		if (layout.drawing !== previous?.drawing) {
			const palette = {
				current: "var(--stroke-color)",
				initial: this.data.fillColor === null ? defaultStroke : "var(--fill-color)",
				document: defaultStroke,
				black: defaultStroke,
				white: "var(--background-color)",
			}
			renderDrawing(this.componentVisualization, layout.drawing, palette, new SVG.Point(mid), box, this.idPrefix)
			this.createSnapPoints()
		}
		this.componentVisualization.transform(this.matrix)
		// see WithSymbolColors
		setColorVariable(this.componentVisualization, "--stroke-color", this.data.drawColor)
		setColorVariable(this.componentVisualization, "--fill-color", this.data.fillColor)
		this.label.show(this.data, layout.label)

		this._bbox = box.transform(this.matrix)
		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints(this.matrix)
	}

	/** One for each pin. The same objects as long as it has the same pins: a drag keeps the ones it started with. */
	private createSnapPoints() {
		const { pins, mid } = this.layout.geometry
		const positions = pins.map(({ point }) => new SVG.Point(point).add(new SVG.Point(mid)))
		const isSame =
			this.snappingPoints?.length === pins.length &&
			pins.every(({ name }, i) => name === this.snappingPoints[i].anchorName)
		if (isSame) {
			positions.forEach((position, i) => this.snappingPoints[i].updateRelPosition(position))
		} else {
			this.snappingPoints = pins.map(({ name }, i) => new SnapPoint(this, name, positions[i]))
		}
	}

	public getSnappingInfo(): SnappingInfo {
		return {
			trackedSnappingPoints: this.snappingPoints,
			additionalSnappingPoints: [new SnapPoint(this, "center", new SVG.Point(this.layout.geometry.mid))],
		}
	}

	protected recalculateSelectionVisuals(): void {
		// not the bounding box of the element, which is wrong in Safari
		const { size, maxStroke } = this.layout.geometry
		const added = selectedBoxWidth + maxStroke
		this.selectionElement
			?.size(size.x + added, size.y + added)
			.transform(this.matrix.multiply(new SVG.Matrix({ translate: [-added / 2, -added / 2] })))
	}

	protected recalculateResizePoints(): void {}

	public placeMove(pos: SVG.Point): void {
		this.move({ position: { x: pos.x, y: pos.y } })
	}
	public placeRotate(angleDeg: number): void {
		this.change(rotateBy(this.data, angleDeg))
	}
	public placeFlip(horizontal: boolean): void {
		this.change(this.kind.flip(this.data, horizontal))
	}
	public placeStep(pos: SVG.Point): boolean {
		this.placeMove(pos)
		return true
	}
	public placeFinish(): void {
		this.finishedPlacing = true
		this.update()
	}

	/** Colors are CSS variables, which change with the theme. It is drawn again if the global defaults changed. */
	public updateTheme(): void {
		if (this.kind.layout(this.data, this.layout).key !== this.layout.key) {
			this.update()
		}
	}
}
