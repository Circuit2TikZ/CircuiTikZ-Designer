import { ChoiceEntry, ChoiceProperty, currentEditor, GlobalDefaultsDialog } from "../internal"
import { setDefault } from "../commands/settings"
import { DEFAULT_SETTINGS } from "../save/writeCircuit"
import type { DocumentFontSize } from "../model/fontSizes"
import { PATH_SETTINGS, pathSettingsOf } from "../model/globalDefaults"
import type { PathSettings } from "../model/surroundings"

type OptionsChoice = keyof PathSettings

type GlobalOption = {
	key: OptionsChoice
	name: string
	/** their keys are the values of the global default, see PATH_SETTINGS */
	choices: { key: string; name: string }[]
}

const voltageOption: GlobalOption = {
	key: "voltages",
	name: "Voltage Style",
	choices: [
		{ key: "american", name: "American Voltages" },
		{ key: "european", name: "European Voltages" },
		{ key: "straight", name: "Straight Voltages" },
		{ key: "raised", name: "Raised Voltages" },
	],
}

const voltageConventionOption: GlobalOption = {
	key: "voltageConvention",
	name: "Voltage Convention",
	choices: [
		{ key: "old", name: "Old Voltage Direction Convention" },
		{ key: "RP", name: "RP Voltage Direction Convention" },
		{ key: "EF", name: "EF Voltage Direction Convention" },
		{ key: "noold", name: "No Old Voltage Direction Convention" },
	],
}

const labelOrientationOption: GlobalOption = {
	key: "labelOrientation",
	name: "Label Orientation",
	choices: [
		{ key: "smart", name: "Smart Label Orientation" },
		{ key: "rotate", name: "Rotated Label Orientation" },
		{ key: "straight", name: "Straight Label Orientation" },
	],
}

// the base font size (LaTeX \documentclass option) of the document the exported diagram is designed to be
// included in. unlike the options above, this is not a tikzpicture option: it only determines the pt sizes
// used to preview \tiny .. \Huge text on the canvas (see setBaseFontSize), so that they match once the
// exported code (which keeps using the relative \tiny .. \Huge commands) is embedded in a document with the
// same base font size.
type BaseFontSizeChoice = ChoiceEntry & { pt: DocumentFontSize }
const baseFontSizeChoices: BaseFontSizeChoice[] = [
	{ key: "10", name: "10pt (default)", pt: 10 },
	{ key: "11", name: "11pt", pt: 11 },
	{ key: "12", name: "12pt", pt: 12 },
]

/** CircuiTikZ's default, which isn't saved */
const circuitikzValue = (setting: OptionsChoice) => PATH_SETTINGS[setting].values[0]

export class EnvironmentVariableController {
	private static _instance: EnvironmentVariableController

	private propertyMap: Map<OptionsChoice, ChoiceProperty<ChoiceEntry>> = new Map()

	private baseFontSizeProperty: ChoiceProperty<BaseFontSizeChoice>

	public static get instance(): EnvironmentVariableController {
		if (!EnvironmentVariableController._instance) {
			EnvironmentVariableController._instance = new EnvironmentVariableController()
		}
		return EnvironmentVariableController._instance
	}

	private constructor() {
		// Initialization code here

		const allOptions = [voltageOption, voltageConventionOption, labelOrientationOption]

		for (const option of allOptions) {
			let choiceProperty = new ChoiceProperty(
				option.name,
				option.choices,
				option.choices.find((choice) => choice.key === circuitikzValue(option.key))
			)
			this.propertyMap.set(option.key, choiceProperty)

			choiceProperty.addChangeListener((ev) => {
				const { key } = ev.value
				const { document } = currentEditor
				setDefault(
					document,
					PATH_SETTINGS[option.key].key,
					key === circuitikzValue(option.key) ? undefined : key
				)
			})
		}

		this.baseFontSizeProperty = new ChoiceProperty(
			"Base Font Size",
			baseFontSizeChoices,
			baseFontSizeChoices.find((choice) => choice.pt === DEFAULT_SETTINGS.baseFontSize),
			"The base font size of the document this diagram will be included in (the \\documentclass[...] option). " +
				"Text on the canvas and the \\tiny .. \\Huge commands in the exported code are sized to match, so they " +
				"come out correctly once the diagram is embedded in a document using this base font size.",
			"baseFontSize"
		)
		this.baseFontSizeProperty.addChangeListener((ev) => {
			currentEditor.document.updateSettings({ baseFontSize: ev.value.pt })
		})
	}

	/** The choices of voltage style, voltage direction and label orientation, shown in the global defaults dialog */
	public get globalOptionProperties(): { property: ChoiceProperty<ChoiceEntry>; key: string }[] {
		return [...this.propertyMap].map(([option, property]) => ({
			property,
			key: PATH_SETTINGS[option].key,
		}))
	}

	/** The choice of the document's font size, shown in the global defaults dialog, although it isn't one */
	public get baseFontSizeElement(): HTMLElement {
		return this.baseFontSizeProperty.getHTMLElement()
	}

	/** Shows the current settings in the dialog, e.g. after loading a file or an undo */
	public showDefaults() {
		GlobalDefaultsDialog.instance.refresh()
		const settings = pathSettingsOf(currentEditor.document.settings.defaults)
		for (const [key, property] of this.propertyMap) {
			property.updateValue(
				property.entries.find((entry) => entry.key === settings[key]),
				true,
				false
			)
		}
		const { baseFontSize } = currentEditor.document.settings
		const size = baseFontSizeChoices.find(({ pt }) => pt === baseFontSize)
		this.baseFontSizeProperty.updateValue(size, true, false)
	}
}
