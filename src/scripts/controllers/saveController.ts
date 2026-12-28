import {
	SelectionController,
	Undo,
	ExportController,
	ImportController,
	ComponentSaveObject,
	CircuitComponent,
	SelectionMode,
	MainController,
	SavedSettings,
	SavedDefaults,
	EnvironmentVariableController,
	GlobalDefaults,
	currentSaveVersion,
	convertSaveFile,
} from "../internal"
import { keepLook } from "../ctikz/keepLook"

export type SaveFileFormat = {
	version: number
	settings: SavedSettings
	/** left out if there are none */
	defaults?: SavedDefaults
	components: ComponentSaveObject[]
}

/** The global defaults for a save file: left out if there are none */
export function savedDefaults(): Pick<SaveFileFormat, "defaults"> {
	const defaults = GlobalDefaults.instance.toJson()
	return Object.keys(defaults).length > 0 ? { defaults } : {}
}

export let emtpySaveState: SaveFileFormat = {
	version: currentSaveVersion,
	settings: {},
	components: [],
}

/**
 * Controller for saving and loading the progress in json format
 */
export class SaveController {
	private static _instance: SaveController
	public static get instance(): SaveController {
		if (!SaveController._instance) {
			SaveController._instance = new SaveController()
		}
		return SaveController._instance
	}

	private constructor() {
		// All DOM wiring for the import modal now lives in ImportController. SaveController is
		// purely concerned with serialising the current scene and applying parsed save files.
	}

	save() {
		let componentArray = []
		for (const component of MainController.instance.circuitComponents) {
			componentArray.push(component.toJson())
		}
		let settingsData = EnvironmentVariableController.instance.toJson()
		let data: SaveFileFormat = {
			version: currentSaveVersion,
			settings: settingsData,
			...savedDefaults(),
			components: componentArray,
		}

		ExportController.instance.exportJSON(JSON.stringify(data, null, 4))
	}

	/**
	 * Open the unified import modal on the Upload tab (legacy Load-button behaviour).
	 *
	 * The real work - file reading, format detection, parsing, diagnostic reporting - is handled
	 * by {@link ImportController}. This method is kept as a thin alias so that every existing
	 * call-site (navbar button, Ctrl+O hotkey, etc.) keeps working unchanged.
	 */
	load() {
		ImportController.instance.open("upload")
	}

	loadFromJSON(saveFile: SaveFileFormat, selectComponents = false) {
		saveFile = convertSaveFile(saveFile)
		//delete current state if necessary
		if ((document.getElementById("loadCheckRemove") as HTMLInputElement).checked) {
			SelectionController.instance.selectAll()
			SelectionController.instance.removeSelection()
		}

		// the base font size and the global defaults apply to the whole canvas, so they are only taken from the file if
		// there is nothing on it. Files without them use the 10pt default and CircuiTikZ's defaults.
		// otherwise the components keep their look, see keepLook
		let saved = saveFile.components
		if (MainController.instance.circuitComponents.length == 0) {
			EnvironmentVariableController.instance.setBaseFontSizeFromJson(saveFile.settings?.baseFontSize)
			GlobalDefaults.instance.fromJson(saveFile.defaults)
			EnvironmentVariableController.instance.showDefaults()
		} else {
			saved = keepLook(saved, saveFile.defaults, GlobalDefaults.instance.toJson()).components
		}

		if (saveFile.settings) {
			EnvironmentVariableController.instance.fromJson(saveFile.settings)
		}

		let components = []
		for (const component of saved) {
			let c = SaveController.fromJson(component)
			if (c) {
				components.push(c)
			}
		}

		if (selectComponents) {
			SelectionController.instance.deactivateSelection()
			SelectionController.instance.activateSelection()
			SelectionController.instance.selectComponents(components, SelectionMode.RESET)
		}
		Undo.addState()
	}

	static fromJson(saveJson: ComponentSaveObject): CircuitComponent {
		return CircuitComponent.fromJson(saveJson)
	}
}
