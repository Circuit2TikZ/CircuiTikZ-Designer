import type { Toolbox } from "../editor/toolbox"

const isTouch = (event: Event): event is TouchEvent => Boolean(window.TouchEvent && event instanceof TouchEvent)

/**
 * Sends the events of the mouse and the fingers to the active tool. Two fingers move the canvas, also during a drag
 * (svg.panzoom.js), and the tool gets nothing until both are lifted.
 */
export function listenToPointer(canvas: SVGSVGElement, tools: Toolbox) {
	let twoFingers = false
	const isOnCanvas = ({ target }: Event) => target instanceof Node && canvas.contains(target)

	const down = (event: MouseEvent | TouchEvent) => {
		if (isTouch(event)) {
			if (event.touches.length > 1) {
				if (!twoFingers) {
					twoFingers = true
					tools.active.cancel?.()
				}
				return
			}
			twoFingers = false
		} else if (event.button !== 0) {
			return
		}
		// No text is selected. And no mouse events after a touch, they would do everything again.
		event.preventDefault()
		tools.active.down?.(event)
	}
	const move = (event: MouseEvent | TouchEvent) => {
		if (!twoFingers && (isOnCanvas(event) || tools.active.followsOutside)) {
			tools.active.move?.(event)
		}
	}
	const up = (event: MouseEvent | TouchEvent) => {
		if (isTouch(event)) {
			if (event.touches.length > 0) return
			if (twoFingers) {
				twoFingers = false
				return
			}
		} else if (event.button !== 0) {
			return
		}
		tools.active.up?.(event, isOnCanvas(event))
	}

	canvas.addEventListener("mousedown", down)
	canvas.addEventListener("touchstart", down, { passive: false })
	// Everywhere, since the button can be released e.g. over the panel. First, before a listener there switches the tool.
	for (const type of ["mousemove", "touchmove"] as const) {
		window.addEventListener(type, move, { capture: true, passive: true })
	}
	for (const type of ["mouseup", "touchend"] as const) {
		window.addEventListener(type, up, { capture: true, passive: true })
	}
	window.addEventListener("touchcancel", () => {
		twoFingers = false
		tools.active.cancel?.()
	})
	canvas.addEventListener("mouseover", ({ target }) => tools.active.hover?.(target as Element))
	canvas.addEventListener("mouseleave", () => tools.active.hover?.(null))
}
