import type * as SVG from "@svgdotjs/svg.js"
import { defaultStroke } from "../../model/color"
import { type LabelPlace, offsetOfLabel, type WithNodeLabel } from "../../model/features/nodeLabel"
import { FormulaElement } from "./formulas"

/** The label beside a node or a polygon on the canvas */
export class NodeLabelElement {
	private readonly formula = new FormulaElement()
	private data: WithNodeLabel
	private place: LabelPlace | null

	/** @param parent the element is added to it */
	constructor(private readonly parent: SVG.Element) {}

	/** @param place null if there is none */
	public show(data: WithNodeLabel, place: LabelPlace | null) {
		this.data = data
		this.place = place
		if (this.formula.show(data.label.value) && this.formula.element) {
			this.parent.add(this.formula.element)
		}
		this.move()
		this.formula.element?.fill(data.label.color ?? defaultStroke)
	}

	private move() {
		const { element } = this.formula
		if (!element || !this.place) {
			return
		}
		const { x, y, x2, y2, w, h } = element.bbox()
		if (w === 0 && h === 0) {
			// Firefox can need a moment until it knows the size of a new formula, e.g. after undo or loading a file
			requestAnimationFrame(() => {
				if (element.node.isConnected && element === this.formula.element) {
					this.move()
				}
			})
			return
		}
		const offset = offsetOfLabel(this.data, this.place, { min: { x, y }, max: { x: x2, y: y2 } })
		element.transform({ translate: [offset.x, offset.y] })
	}
}
