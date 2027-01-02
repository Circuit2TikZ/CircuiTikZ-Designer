import * as SVG from "@svgdotjs/svg.js"
import type { Canvas } from "../canvas"
import { defaultStroke } from "../../model/color"
import { type SnappingInfo, SnapPoint } from "../snapping/snapPoint"
import { rotateBy } from "../../model/geometry/nodePlace"
import type { Vector } from "../../model/values"
import { symbolOf } from "../../model/kinds/components"
import {
	type NodeSymbol,
	nodeSymbolKind,
	type NodeSymbolKind,
	type NodeSymbolLayout,
} from "../../model/kinds/nodeSymbol"
import { cornersOf, selectedBoxWidth } from "../selectionHelper"
import { createDrawingIdPrefix, renderDrawing, setColorVariable } from "../symbolDrawing"
import { ComponentView } from "./componentView"
import { NodeLabelElement } from "./nodeLabelElement"

/** A node symbol from `model/kinds/nodeSymbol.ts` on the canvas */
export class NodeSymbolView extends ComponentView<NodeSymbol> {
	private readonly kind: NodeSymbolKind
	private layout: NodeSymbolLayout
	private matrix: SVG.Matrix
	private readonly label = new NodeLabelElement(this.visualization)
	private readonly idPrefix = createDrawingIdPrefix()

	constructor(canvas: Canvas, data: NodeSymbol) {
		super(canvas, data)
		this.kind = nodeSymbolKind(symbolOf(data))
		this.componentVisualization = this.canvas.svg.group()
		this.visualization.add(this.componentVisualization)
		this.dragElement = this.componentVisualization
		this.redraw()
	}

	/** From the coordinates of the drawing to world coordinates */
	public getTransformMatrix(): SVG.Matrix {
		return this.matrix
	}

	protected redraw(): void {
		const previous = this.layout
		const layout = this.canvas.editor.layouts.of(this.data)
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

	/** Where a pin of a flip-flop or a multiplexer starts and ends on the canvas. Null if it has no such pin. */
	public pinEnds(pin: string): [SVG.Point, SVG.Point] | null {
		const { drawing, geometry } = this.layout
		const end = drawing.anchor(pin)
		if (!end) return null
		// CircuiTikZ's name of the anchor at the border, e.g. "bpin 1"
		const start = drawing.anchor("b" + pin) ?? end
		const place = (point: Vector) => new SVG.Point(point).add(new SVG.Point(geometry.mid)).transform(this.matrix)
		return [place(start), place(end)]
	}

	public getSnappingInfo(): SnappingInfo {
		return {
			trackedSnappingPoints: this.snappingPoints,
			additionalSnappingPoints: [new SnapPoint(this, "center", new SVG.Point(this.layout.geometry.mid))],
		}
	}

	public get corners() {
		const { x, y } = this.layout.geometry.size
		return cornersOf(new SVG.Box(0, 0, x, y), this.matrix)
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
		this.change({ position: { x: pos.x, y: pos.y } })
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
		this.redraw()
	}
}
