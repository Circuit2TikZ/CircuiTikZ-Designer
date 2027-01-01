import * as SVG from "@svgdotjs/svg.js"
import { convertTextToNativeSVGText, defaultStroke, ExportController, textToSVG } from "../internal"
import { DIRECTIONS } from "../model/directions"
import { shownText } from "../model/features/text"
import { type Rectangle, rectangleKind, type RectangleLayout } from "../model/kinds/rectangle"
import { rectRectIntersection } from "../utils/selectionHelper"
import { BoxComponent } from "./boxComponent"

export { fontSizeEntries as fontSizes } from "../model/fontSizes"

/** A rectangle from `model/kinds/rectangle.ts` on the canvas */
export class RectangleComponent extends BoxComponent<Rectangle, RectangleLayout> {
	private textElement: SVG.G | null = null

	/** @param createAsText whether it is for a text: its outline is only visible until it is placed */
	public constructor(private readonly createAsText = false) {
		super(rectangleKind.create(createAsText), (canvas) => canvas.rect(0, 0), DIRECTIONS)
		this.displayName = "Rectangle"
	}

	protected createLayout() {
		return rectangleKind.layout(this.data)
	}
	protected createRows(isTaken: (name: string) => boolean) {
		return rectangleKind.rows(this.data, isTaken)
	}

	/** Is always the last element, above the label */
	protected drawMore(): void {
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
