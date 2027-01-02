import type * as SVG from "@svgdotjs/svg.js"
import type { Canvas } from "./canvas"
import { NodeSymbolView } from "./views/nodeSymbolView"

/** Marks one pin of the selected components, while the panel is used to change its label */
export class PinHighlight {
	private pin: string | null = null
	private lines: SVG.Line[] = []

	constructor(private readonly canvas: Canvas) {
		// the pin can move, e.g. with another number of pins, or its component can be removed
		canvas.editor.document.subscribe(() => this.pin && this.draw())
	}

	/** @param pin the name of its anchor, or null for none */
	public show(pin: string | null) {
		if (pin === this.pin) return
		this.pin = pin
		this.draw()
	}

	private draw() {
		this.lines.forEach((line) => line.remove())
		this.lines = []
		if (!this.pin) return
		const { document, selection } = this.canvas.editor
		for (const id of selection.ids) {
			const view = document.has(id) ? this.canvas.views.get(id) : null
			const ends = view instanceof NodeSymbolView ? view.pinEnds(this.pin) : null
			if (!ends) continue
			const [from, to] = ends
			const line = this.canvas.marks.line(from.x, from.y, to.x, to.y).addClass("pinHighlight pointerNone")
			this.lines.push(line)
		}
	}
}
