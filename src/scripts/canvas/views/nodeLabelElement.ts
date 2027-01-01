import type * as SVG from "@svgdotjs/svg.js"
import { defaultStroke } from "../../model/color"
import { type LabelPlace, offsetOfLabel, type WithNodeLabel } from "../../model/features/nodeLabel"
import { LabelText } from "./labelText"

/** The label beside a node or a polygon on the canvas */
export class NodeLabelElement {
	private readonly text = new LabelText()
	private data: WithNodeLabel
	private place: LabelPlace | null

	/** @param parent the element is added to it */
	constructor(private readonly parent: SVG.Element) {}

	/** @param place null if there is none */
	public show(data: WithNodeLabel, place: LabelPlace | null) {
		this.data = data
		this.place = place
		if (this.text.show(data.label.value) && this.text.element) {
			this.parent.add(this.text.element)
		}
		this.move()
		this.text.element?.fill(data.label.color ?? defaultStroke)
	}

	private move() {
		const { element } = this.text
		if (!element || !this.place) {
			return
		}
		const { x, y, x2, y2, w, h } = element.bbox()
		if (w === 0 && h === 0) {
			// Firefox can need a moment until it knows the size of a new text, e.g. after undo or loading a file
			requestAnimationFrame(() => {
				if (element.node.isConnected && element === this.text.element) {
					this.move()
				}
			})
			return
		}
		const offset = offsetOfLabel(this.data, this.place, { min: { x, y }, max: { x: x2, y: y2 } })
		element.transform({ translate: [offset.x, offset.y] })
	}
}
