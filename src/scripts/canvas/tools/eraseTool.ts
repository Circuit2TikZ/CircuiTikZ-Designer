import * as SVG from "@svgdotjs/svg.js"
import type { Canvas } from "../canvas"
import type { Tool } from "../../editor/toolbox"

/** Erases what is under the mouse while the button is held: one undo step */
export class EraseTool implements Tool {
	public readonly name = "erase"
	private isErasing = false

	constructor(private readonly canvas: Canvas) {}

	public start() {
		this.canvas.svg.node.classList.add("eraseCursor")
	}

	public stop() {
		this.canvas.svg.node.classList.remove("eraseCursor")
		this.cancel()
	}

	public down(event: MouseEvent | TouchEvent) {
		this.isErasing = true
		this.erase(event)
	}

	public move(event: MouseEvent | TouchEvent) {
		if (this.isErasing) this.erase(event)
	}

	public up() {
		this.cancel()
	}

	public cancel() {
		this.closeStep()
		this.isErasing = false
	}

	public closeStep() {
		if (this.isErasing) this.canvas.editor.history.commit()
	}

	private erase(event: MouseEvent | TouchEvent) {
		const { x, y } = this.canvas.pointOf(event)
		const box = new SVG.Box(x - 5, y - 5, 10, 10)
		// the one in front
		const component = this.canvas.views.all.findLast((component) => component.isInsideSelectionRectangle(box))
		if (component) this.canvas.views.remove(component)
	}
}
