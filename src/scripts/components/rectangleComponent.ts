import * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	CircuitComponent,
	convertTextToNativeSVGText,
	defaultStroke,
	ExportController,
	textToSVG,
} from "../internal"
import type { SavedFields } from "../model/feature"
import { offsetOfLabel } from "../model/features/nodeLabel"
import { drawnStroke } from "../model/features/stroke"
import { shownText } from "../model/features/text"
import { type Rectangle, rectangleKind, type RectangleLayout } from "../model/kinds/rectangle"
import { rectRectIntersection } from "../utils/selectionHelper"
import { BoxComponent } from "./boxComponent"
import { FormulaElement } from "./modelComponent"

export { fontSizeEntries as fontSizes } from "../model/fontSizes"

/** A rectangle from `model/kinds/rectangle.ts` on the canvas */
export class RectangleComponent extends BoxComponent<Rectangle> {
	static {
		CircuitComponent.jsonSaveMap.set("rect", RectangleComponent)
	}

	declare protected dragElement: SVG.Rect
	declare public componentVisualization: SVG.Rect
	private readonly label = new FormulaElement()
	private textElement: SVG.G | null = null
	private layout: RectangleLayout

	/** @param createAsText whether it is for a text: its outline is only visible until it is placed */
	public constructor(private readonly createAsText = false) {
		super()
		this.displayName = "Rectangle"
		this.data = rectangleKind.create(createAsText)
		this.layout = rectangleKind.layout(this.data)

		const { canvas } = CanvasController.instance
		this.componentVisualization = canvas.rect(0, 0)
		this.componentVisualization.hide()
		this.dragElement = canvas.rect(0, 0)
		this.dragElement.attr({ fill: "transparent", stroke: "none" })
		this.visualization.add(this.componentVisualization)
		this.visualization.add(this.dragElement)
	}

	protected read(saved: SavedFields) {
		return rectangleKind.read(saved)
	}
	protected write() {
		return rectangleKind.write(this.data)
	}
	protected createRows(isTaken: (name: string) => boolean) {
		return rectangleKind.rows(this.data, isTaken)
	}

	public getTransformMatrix(): SVG.Matrix {
		return new SVG.Matrix(this.layout.matrix)
	}

	protected redraw(): void {
		const { size, fill, label } = this.data
		this.layout = rectangleKind.layout(this.data)
		const matrix = this.getTransformMatrix()
		const { body } = this.layout

		this.dragElement.size(size.x, size.y).transform(matrix)
		this.componentVisualization
			.size(body.size.x, body.size.y)
			.center(size.x / 2, size.y / 2)
			.transform(matrix)
			.attr({ rx: body.radius || null, ry: body.radius || null })
		this.componentVisualization.stroke({
			color: this.data.stroke.color ?? defaultStroke,
			...drawnStroke(this.data),
		})
		this.componentVisualization.fill({ color: fill.color ?? "none", opacity: fill.opacity })

		if (this.label.show(label.value) && this.label.element) {
			this.visualization.add(this.label.element)
		}
		this.placeLabel()
		this.label.element?.fill(label.color ?? defaultStroke)
		this.drawText()
		this.updateBox()
	}

	private placeLabel() {
		const { element } = this.label
		if (!element || !this.layout.label) {
			return
		}
		const { x, y, x2, y2, w, h } = element.bbox()
		if (w === 0 && h === 0) {
			// Firefox can need a moment until it knows the size of a new formula, e.g. after undo or loading a file
			requestAnimationFrame(() => {
				if (element.node.isConnected && element === this.label.element) {
					this.placeLabel()
				}
			})
			return
		}
		const offset = offsetOfLabel(this.data, this.layout.label, { min: { x, y }, max: { x: x2, y: y2 } })
		element.transform({ translate: [offset.x, offset.y] })
	}

	/** Is always the last element, above the label */
	private drawText() {
		this.textElement?.remove()
		this.textElement = null
		const text = shownText(this.data)
		if (text === "") {
			return
		}
		const { position: corner, size } = this.layout.textBox
		const box = new SVG.Box(corner.x, corner.y, size.x, size.y)
		const { color, hyphenation } = this.data.text
		this.textElement = convertTextToNativeSVGText(
			{ ...this.data.text, text, color: color ?? defaultStroke },
			box,
			hyphenation
		)
		const { position, rotation } = this.data
		this.textElement.transform(new SVG.Matrix({ rotate: -rotation, origin: [position.x, position.y] }))
		this.textElement.node.style.pointerEvents = "none"
		this.visualization.add(this.textElement)
	}

	protected show(): void {
		this.componentVisualization.show()
	}

	protected applyJson(saved: Parameters<BoxComponent<Rectangle>["applyJson"]>[0]): void {
		super.applyJson(saved)
		this.show()
	}

	public static fromJson(): RectangleComponent {
		return new RectangleComponent()
	}

	public flip(horizontal: boolean): void {
		this.move(rectangleKind.flip(this.data, horizontal))
	}

	public placeFinish(): void {
		if (!this.finishedPlacing) {
			this.data = { ...this.data, ...rectangleKind.finish(this.data) }
		}
		super.placeFinish()
	}

	public copyForPlacement(): RectangleComponent {
		return new RectangleComponent(this.createAsText)
	}

	/** Colors are CSS variables, which change with the theme */
	public updateTheme(): void {}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		const { position, size, rotation } = this.data
		const box = new SVG.Box(position.x - size.x / 2, position.y - size.y / 2, size.x, size.y)
		return rectRectIntersection(box, selectionRectangle, rotation)
	}

	public toTikzString(): string {
		return rectangleKind.tikz(this.data, this.layout, {
			createName: (prefix) => ExportController.instance.createExportID(prefix),
		})
	}

	/** The text as paths: the font isn't available elsewhere */
	public toSVG(defs: Map<string, SVG.Element>): SVG.Element {
		const copy = super.toSVG(defs)
		for (const text of copy.find("text") as SVG.List<SVG.Text>) {
			const fontSize = new SVG.Number(text.attr("font-size")).convertToUnit("px").value
			const group = new SVG.G()
			group.fill(text.fill())
			group.transform(text.transform())
			for (const { node } of text.find("tspan")) {
				const [x, y] = ["x", "y"].map((name) => Number.parseFloat(node.getAttribute(name)))
				group.add(new SVG.Path({ d: textToSVG.getD(node.textContent, { x, y, fontSize }) }))
			}
			text.parent().add(group)
			text.remove()
		}
		return copy
	}
}
