import * as SVG from "@svgdotjs/svg.js"
import { CanvasController, currentEditor, MainController } from "../internal"
import type { Tool } from "../editor/toolbox"

/** Erases what is under the mouse while the button is held: one undo step */
export class EraseTool implements Tool {
	public readonly name = "erase"
	private isErasing = false

	public start() {
		CanvasController.instance.canvas.node.classList.add("eraseCursor")
	}

	public stop() {
		CanvasController.instance.canvas.node.classList.remove("eraseCursor")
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
		if (this.isErasing) currentEditor.history.commit()
	}

	private erase(event: MouseEvent | TouchEvent) {
		const { x, y } = CanvasController.eventToPoint(event, false)
		const box = new SVG.Box(x - 5, y - 5, 10, 10)
		// the one in front
		const component = MainController.instance.placedComponents.findLast((component) =>
			component.isInsideSelectionRectangle(box)
		)
		if (component) MainController.instance.removeComponent(component)
	}
}
