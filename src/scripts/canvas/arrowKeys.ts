import { moveBy } from "../commands/arrange"
import type { Canvas } from "./canvas"

const DIRECTIONS: Record<string, { x: number; y: number }> = {
	ArrowRight: { x: 1, y: 0 },
	ArrowLeft: { x: -1, y: 0 },
	ArrowUp: { x: 0, y: -1 },
	ArrowDown: { x: 0, y: 1 },
}
/** How far the canvas moves, on the screen. Components only move by one pixel. */
const CANVAS_STEP = 20

/** The arrow keys move the selection, or the canvas if nothing is selected */
export function listenToArrowKeys(canvas: Canvas) {
	const { editor } = canvas
	// A held key repeats keydown, so the undo step is only finished on release: one step per key press
	let hasMoved = false
	const finish = () => {
		if (hasMoved) {
			hasMoved = false
			editor.history.commit()
		}
	}
	document.addEventListener("keyup", ({ key }) => {
		if (key in DIRECTIONS) finish()
	})
	// the keyup is lost if the window loses the focus while the key is held
	window.addEventListener("blur", finish)

	document.addEventListener("keydown", ({ key, target, defaultPrevented }) => {
		// a button keeps the focus after a click, but doesn't use the arrow keys itself, except in menus and open
		// dialogs (also for a moment the close button of a closed one). Lists and tabs prevent the default if they do.
		const isOnButton =
			target instanceof HTMLButtonElement &&
			!target.matches(
				"[data-bs-toggle=dropdown], .modal.show *, .offcanvas.show *, .dropdown-menu *, #overlays *"
			)
		if (!(key in DIRECTIONS) || defaultPrevented || (target !== document.body && !isOnButton)) return

		const { x, y } = DIRECTIONS[key]
		if (editor.selection.size > 0) {
			moveBy(editor, editor.selection.ids, { x: x / canvas.zoom, y: y / canvas.zoom })
			hasMoved = true
		} else {
			canvas.moveBy((x * CANVAS_STEP) / canvas.zoom, (y * CANVAS_STEP) / canvas.zoom)
		}
	})
}
