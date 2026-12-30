import * as SVG from "@svgdotjs/svg.js"

import { MainController, CanvasController, Undo } from "../internal"

/**
 * Controller for the erase function/mode.
 */
export class EraseController {
	private static _instance: EraseController

	private constructor() {
		this.moveStart = this.moveStart.bind(this)
		this.moveListener = this.moveListener.bind(this)
		this.addUndo = this.addUndo.bind(this)
	}

	public static get instance(): EraseController {
		if (!EraseController._instance) {
			EraseController._instance = new EraseController()
		}
		return EraseController._instance
	}

	private dragging = false
	private didErase = false

	public get isErasing(): boolean {
		return this.dragging
	}

	public deactivate() {
		// unregister move listener
		CanvasController.instance.canvas.node.classList.remove("eraseCursor")

		CanvasController.instance.canvas.off("mousedown", this.moveStart)
		CanvasController.instance.canvas.off("touchstart", this.moveStart)

		CanvasController.instance.canvas.off("mousemove", this.moveListener)
		CanvasController.instance.canvas.off("touchmove", this.moveListener)

		SVG.off(window, "mouseup", this.addUndo)
		SVG.off(window, "touchend", this.addUndo)
		SVG.off(window, "touchcancel", this.addUndo)
		// e.g. Escape while the mouse is still held
		this.finish()
	}

	public activate() {
		CanvasController.instance.canvas.node.classList.add("eraseCursor")

		CanvasController.instance.canvas.on("mousedown", this.moveStart)
		CanvasController.instance.canvas.on("touchstart", this.moveStart)

		CanvasController.instance.canvas.on("mousemove", this.moveListener)
		CanvasController.instance.canvas.on("touchmove", this.moveListener)

		// not only on the canvas: a dialog could be open by then
		SVG.on(window, "mouseup", this.addUndo)
		SVG.on(window, "touchend", this.addUndo)
		SVG.on(window, "touchcancel", this.addUndo)
	}

	private moveStart(event: MouseEvent | TouchEvent) {
		if (event instanceof MouseEvent && event.button !== 0) {
			return
		}

		if (window.TouchEvent && event instanceof TouchEvent && event.touches.length !== 1) {
			return
		}
		// no mouse events after a touch, they would erase again
		event.preventDefault()
		this.dragging = true
		// a click without moving erases, too
		this.findAndErase(CanvasController.eventToPoint(event, false))
	}

	private moveListener(event: MouseEvent | TouchEvent) {
		if (!this.dragging) {
			return
		}

		if (
			(event instanceof MouseEvent &&
				(event.buttons & 1 || (event.type !== "mousemove" && event.button === 0))) ||
			(window.TouchEvent && event instanceof TouchEvent && window.TouchEvent && event.touches.length === 1)
		) {
			this.findAndErase(CanvasController.eventToPoint(event, false))
		}
	}

	private addUndo(event: MouseEvent | TouchEvent) {
		if (event instanceof MouseEvent && event.button !== 0) {
			return
		}
		if (window.TouchEvent && event instanceof TouchEvent && event.touches.length !== 0) {
			return
		}
		this.finish()
	}

	/** Everything erased until now becomes one undo step */
	private finish() {
		if (this.didErase) {
			Undo.addState()
			this.didErase = false
		}
		this.dragging = false
	}

	private findAndErase(pos: SVG.Point) {
		let intersectionRect = new SVG.Box(pos.x - 5, pos.y - 5, 10, 10)
		// the one in front
		const component = MainController.instance.circuitComponents.findLast((component) =>
			component.isInsideSelectionRectangle(intersectionRect)
		)
		if (component) {
			MainController.instance.removeComponent(component)
			this.didErase = true
		}
	}
}
