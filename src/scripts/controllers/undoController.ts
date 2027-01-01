import {
	EraseController,
	MainController,
	SelectionController,
	SaveController,
	SelectionMode,
	SaveFileFormat,
	currentSaveVersion,
	EnvironmentVariableController,
	GlobalDefaults,
	savedDefaults,
	isDragging,
	createComponent,
} from "../internal"

/**
 * Class handling undo and redo via save states
 * @class
 */
export class Undo {
	private static states: SaveFileFormat[] = []

	private static currentIndex = -1

	//TODO discuss if selections should be remembered or not???
	public static addState() {
		// get json object
		let components = []
		for (const component of MainController.instance.placedComponents) {
			let componentObject = component.toJson()
			componentObject.selected = component.isSelected
			components.push(componentObject)
		}

		let currentState: SaveFileFormat = {
			version: currentSaveVersion,
			settings: EnvironmentVariableController.instance.toJson(),
			...savedDefaults(),
			components: components,
		}

		let shouldAddState = true
		if (Undo.states.length > 0) {
			let compareState = Undo.states.at(Undo.currentIndex)
			if (Undo.contentJson(compareState) == Undo.contentJson(currentState)) {
				// Nothing changed since the last state -> no new state. A different selection doesn't count: it
				// would be an undo step without a visible change and discard the redo history.
				// sometimes needed for more complicated scenarios
				shouldAddState = false
			}
		}

		// push state on stack
		if (shouldAddState) {
			Undo.states = Undo.states.slice(0, Undo.currentIndex + 1)
			Undo.states.push(currentState)
			Undo.currentIndex = Undo.states.length - 1
			MainController.instance.scheduleTabSave()
		}
	}

	/** the state without the selection, for comparisons */
	private static contentJson(state: SaveFileFormat): string {
		// JSON.stringify leaves out undefined values
		const components = state.components.map((component) => ({ ...component, selected: undefined }))
		return JSON.stringify({ ...state, components })
	}

	public static getCurrentState() {
		return Undo.states[Undo.currentIndex]
	}

	public static undo() {
		// What a held mouse button changed until now has no state yet. It is the step to undo.
		if (isDragging() || EraseController.instance.isErasing) {
			Undo.addState()
		}
		Undo.currentIndex -= 1
		if (Undo.currentIndex < 0) {
			Undo.currentIndex = 0
			return
		}
		Undo.loadState()
	}

	public static redo() {
		Undo.currentIndex += 1
		if (Undo.currentIndex >= Undo.states.length) {
			Undo.currentIndex = Undo.states.length - 1
			return
		}
		Undo.loadState()
	}

	private static loadState() {
		// remove all components
		while (MainController.instance.circuitComponents.length > 0) {
			MainController.instance.removeComponent(MainController.instance.circuitComponents[0])
		}

		// load state
		let state = Undo.states[Undo.currentIndex].components

		EnvironmentVariableController.instance.fromJson(Undo.states[Undo.currentIndex].settings)
		GlobalDefaults.instance.fromJson(Undo.states[Undo.currentIndex].defaults)
		EnvironmentVariableController.instance.showDefaults()
		// before the components are created, their text uses it
		EnvironmentVariableController.instance.setBaseFontSizeFromJson(
			Undo.states[Undo.currentIndex].settings?.baseFontSize
		)
		let components = []

		for (const component of state) {
			let initalializedComponenent = createComponent(component)
			if (component.selected && initalializedComponenent) {
				components.push(initalializedComponenent)
			}
		}

		// also without a selection: otherwise the removed components stay selected and in the properties panel
		SelectionController.instance.selectComponents(components, SelectionMode.RESET)
		MainController.instance.scheduleTabSave()
	}
}
