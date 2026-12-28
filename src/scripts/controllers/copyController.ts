import { Point } from "@svgdotjs/svg.js"
import {
	ComponentSaveObject,
	convertSaveFile,
	currentSaveVersion,
	GlobalDefaults,
	isNewerSaveVersion,
	SavedDefaults,
	MainController,
	MessageData,
	SaveController,
	SelectionController,
	SelectionMode,
	Undo,
} from "../internal"
import { keepLook } from "../ctikz/keepLook"
import { countChangedByConvention } from "../ctikz/voltageConvention"
import { removeNames } from "../utils/uniqueNames"
import { showWarning } from "../utils/warningToast"

type Clipboard = {
	version: number
	components: ComponentSaveObject[]
	selectionPos: Point
	/** the global defaults of the tab it was copied in, missing in older versions: CircuiTikZ's */
	defaults?: SavedDefaults
}

/**
 * Class handling copy, paste and cut
 * @class
 */
export class CopyPaste {
	private static clipboard: Clipboard | null = null

	public static copy() {
		if (SelectionController.instance.hasSelection()) {
			let components: ComponentSaveObject[] = []
			for (const component of SelectionController.instance.currentlySelectedComponents) {
				let componentObject = component.toJson()
				removeNames(componentObject)
				components.push(componentObject)
			}

			let bbox = SelectionController.instance.getOverallBoundingBox()

			CopyPaste.clipboard = {
				version: currentSaveVersion,
				components: components,
				selectionPos: new Point(bbox.cx, bbox.cy),
				defaults: GlobalDefaults.instance.toJson(),
			}

			MainController.instance.sendBroadcastMessage("clipboard", CopyPaste.clipboard)
		}
	}

	/** Takes over what was copied in another tab, where another version of the app can be open */
	public static setClipboard(clipboard: Clipboard) {
		if (!isNewerSaveVersion(clipboard.version)) {
			this.clipboard = convertSaveFile(clipboard)
		}
	}

	public static paste() {
		if (CopyPaste.clipboard && Object.keys(CopyPaste.clipboard).length === 0) {
			return
		}

		if (!CopyPaste.clipboard) {
			return
		}

		SelectionController.instance.deactivateSelection()
		SelectionController.instance.activateSelection()

		let allComponents = []

		// from another tab with other global defaults: the components keep their look. What they can't keep
		// (`voltage dir`) is the target's.
		const source = CopyPaste.clipboard.defaults ?? {}
		const target = GlobalDefaults.instance.toJson()
		const { components, notKept } = keepLook(CopyPaste.clipboard.components, source, target)
		for (const component of components) {
			allComponents.push(SaveController.fromJson(component))
		}

		if (allComponents.length > 0) {
			SelectionController.instance.selectComponents(allComponents, SelectionMode.RESET)
		}
		SelectionController.instance.moveSelectionTo(new Point(CopyPaste.clipboard.selectionPos).add(new Point(20, 20)))
		Undo.addState()

		if (notKept.includes("voltage dir")) {
			CopyPaste.warnAboutConvention(components, source, target)
		}
	}

	/** Voltages and currents can point the other way with the voltage convention of this project */
	private static warnAboutConvention(
		components: ComponentSaveObject[],
		source: SavedDefaults,
		target: SavedDefaults
	) {
		const [from, to] = [source, target].map((defaults) => String(defaults["voltage dir"] ?? "noold"))
		const count = countChangedByConvention(components, from, to, target["voltage"] as string)
		if (count > 0) {
			showWarning(
				`The voltage or current of ${count == 1 ? "a pasted component" : `${count} pasted components`} is drawn ` +
					`differently here: this project uses another voltage convention (${to} instead of ${from}). ` +
					"Check the directions and signs."
			)
		}
	}

	public static cut() {
		if (SelectionController.instance.hasSelection()) {
			CopyPaste.copy()

			for (const component of SelectionController.instance.currentlySelectedComponents) {
				MainController.instance.removeComponent(component)
			}
			Undo.addState()
		}
	}
}
