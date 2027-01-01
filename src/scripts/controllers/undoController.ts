import {
	ComponentPlacer,
	currentEditor,
	EraseController,
	interruptDrag,
	MainController,
	SelectionController,
	SnapController,
} from "../internal"

/** Undo steps, see `state/history.ts`. Here is what else has to happen on the page. */
export class Undo {
	/** What changed until now becomes one step, if anything did */
	public static addState() {
		if (currentEditor.history.commit()) {
			MainController.instance.scheduleTabSave()
		}
	}

	/** Does something that is one step */
	public static step(action: () => void) {
		action()
		Undo.addState()
	}

	public static undo() {
		Undo.finishHeldMouse()
		if (currentEditor.history.undo()) {
			Undo.showState()
		}
	}

	public static redo() {
		Undo.finishHeldMouse()
		if (currentEditor.history.redo()) {
			Undo.showState()
		}
	}

	/** What a held mouse button changed until now has no step yet. It is the one to undo. */
	private static finishHeldMouse() {
		interruptDrag()
		if (EraseController.instance.isErasing) {
			Undo.addState()
		}
	}

	private static showState() {
		SelectionController.instance.showSelection()
		if (ComponentPlacer.instance.component) {
			// it snaps to the components that are there now
			SnapController.instance.updateSnapPoints(ComponentPlacer.instance.component, false)
		}
		MainController.instance.scheduleTabSave()
	}
}
