import { currentEditor, MainController, SelectionController, SnapController, placeTool, tools } from "../internal"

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
		tools.active.closeStep?.()
		if (currentEditor.history.undo()) {
			Undo.showState()
		}
	}

	public static redo() {
		tools.active.closeStep?.()
		if (currentEditor.history.redo()) {
			Undo.showState()
		}
	}

	private static showState() {
		SelectionController.instance.showSelection()
		if (placeTool.component) {
			// it snaps to the components that are there now
			SnapController.instance.updateSnapPoints(placeTool.component, false)
		}
		MainController.instance.scheduleTabSave()
	}
}
