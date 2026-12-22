import {
	ButtonGridProperty,
	ChoiceEntry,
	ChoiceProperty,
	DocumentBaseFontSize,
	getBaseFontSize,
	GlobalDefaults,
	GlobalDefaultsDialog,
	MainController,
	SectionHeaderProperty,
	setBaseFontSize,
} from "../internal"

export type StylePreset = "default" | "american" | "european"

export type GlobalTikzSettings = Record<OptionsChoice, string>

/** The settings in a save file. Unknown ones are kept. */
export type SavedSettings = { baseFontSize?: number } & Record<string, unknown>

type OptionsChoice = "voltages" | "voltageConvention" | "labelOrientation"

type GlobalOption = {
	key: OptionsChoice
	name: string
	/** the global default it sets, the keys of the choices are its values */
	ctikzKey: string
	choices: { key: string; name: string }[]
}

const voltageOption: GlobalOption = {
	key: "voltages",
	name: "Voltage Style",
	ctikzKey: "voltage",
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
	ctikzKey: "voltage dir",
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
	ctikzKey: "label/align",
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
type BaseFontSizeChoice = ChoiceEntry & { pt: DocumentBaseFontSize }
const baseFontSizeChoices: BaseFontSizeChoice[] = [
	{ key: "10", name: "10pt (default)", pt: 10 },
	{ key: "11", name: "11pt", pt: 11 },
	{ key: "12", name: "12pt", pt: 12 },
]

// "default" are CircuiTikZ's defaults with the package options of the app (`documentOptions.package`): they aren't saved
const STYLE_PRESETS: Record<StylePreset, Partial<Record<OptionsChoice, string>>> = {
	default: {
		voltages: "european",
		voltageConvention: "noold",
		labelOrientation: "smart",
	},
	american: {
		voltages: "american",
	},
	european: {
		voltages: "european",
	},
}

export class EnvironmentVariableController {
	private static _instance: EnvironmentVariableController

	/** Settings of the file that this version doesn't know, e.g. from a newer version. They are saved again. */
	private unknownSettings: Record<string, unknown> = {}

	private htmlElement: HTMLDivElement

	private propertyMap: Map<OptionsChoice, ChoiceProperty<ChoiceEntry>> = new Map()
	private optionsMap: Map<OptionsChoice, GlobalOption> = new Map()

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

		let defaults = STYLE_PRESETS["default"]

		for (const option of allOptions) {
			let choiceProperty = new ChoiceProperty(
				option.name,
				option.choices,
				option.choices.find((choice) => choice.key === defaults[option.key])
			)
			this.propertyMap.set(option.key, choiceProperty)

			choiceProperty.addChangeListener((ev) => {
				this.setDefault(option, ev.value.key)
				this.updateComponents()
			})

			this.optionsMap.set(option.key, option)
		}

		this.baseFontSizeProperty = new ChoiceProperty(
			"Base Font Size",
			baseFontSizeChoices,
			baseFontSizeChoices.find((choice) => choice.pt === getBaseFontSize()),
			"The base font size of the document this diagram will be included in (the \\documentclass[...] option). " +
				"Text on the canvas and the \\tiny .. \\Huge commands in the exported code are sized to match, so they " +
				"come out correctly once the diagram is embedded in a document using this base font size.",
			"baseFontSize"
		)
		this.baseFontSizeProperty.addChangeListener((ev) => {
			setBaseFontSize(ev.value.pt)
			MainController.instance.circuitComponents.forEach((component) => component.redrawText())
		})
	}

	/** The values of the global defaults that this panel sets, CircuiTikZ's if they aren't set */
	public getGlobalSettings(): GlobalTikzSettings {
		const settings = {} as GlobalTikzSettings
		for (const option of this.optionsMap.values()) {
			const value = GlobalDefaults.instance.get(option.ctikzKey)
			const known = option.choices.some((choice) => choice.key === value)
			settings[option.key] = known ? String(value) : STYLE_PRESETS["default"][option.key]
		}
		return settings
	}

	/** Sets a global default, CircuiTikZ's default isn't stored */
	private setDefault(option: GlobalOption, value: string) {
		GlobalDefaults.instance.set(option.ctikzKey, value === STYLE_PRESETS["default"][option.key] ? undefined : value)
	}

	private updateComponents() {
		MainController.instance.circuitComponents.forEach((component) => {
			component.update()
		})
	}

	private applyStylePreset = (style: StylePreset) => {
		let preset = STYLE_PRESETS[style]
		for (const key of Object.keys(preset)) {
			this.setDefault(this.optionsMap.get(key as OptionsChoice), preset[key as OptionsChoice])
		}
		this.showDefaults()
		this.updateComponents()
	}

	/** The choices of voltage style, voltage direction and label orientation, shown in the global defaults dialog */
	public get globalOptionProperties(): { property: ChoiceProperty<ChoiceEntry>; key: string }[] {
		return [...this.propertyMap].map(([option, property]) => ({
			property,
			key: this.optionsMap.get(option).ctikzKey,
		}))
	}

	/** Shows the current global defaults in the panel and the dialog, e.g. after loading a file or an undo */
	public showDefaults() {
		GlobalDefaultsDialog.instance.refresh()
		const settings = this.getGlobalSettings()
		for (const [key, property] of this.propertyMap) {
			property.updateValue(
				property.entries.find((entry) => entry.key === settings[key]),
				true,
				false
			)
		}
	}

	public getHTML(): HTMLDivElement {
		if (this.htmlElement) return this.htmlElement

		this.htmlElement = document.createElement("div")
		this.htmlElement.id = "envVarView"
		this.htmlElement.classList.add("container-fluid", "w-100", "m-0", "gap-3", "px-0")

		this.htmlElement.appendChild(new SectionHeaderProperty("Document Font Size").getHTMLElement())
		this.htmlElement.appendChild(this.baseFontSizeProperty.getHTMLElement())

		this.htmlElement.appendChild(new SectionHeaderProperty("Environment Variable Presets").getHTMLElement())
		let presetButtons = new ButtonGridProperty(
			3,
			[
				["Default", "reset_settings"],
				["American", "attach_money"],
				["European", "euro"],
			],
			[
				(ev) => {
					this.applyStylePreset("default")
				},
				(ev) => {
					this.applyStylePreset("american")
				},
				(ev) => {
					this.applyStylePreset("european")
				},
			]
		)

		this.htmlElement.appendChild(presetButtons.getHTMLElement())

		const dialogButton = new ButtonGridProperty(
			1,
			[["Global defaults…", "tune"]],
			[() => GlobalDefaultsDialog.instance.open()],
			false,
			["Voltages, labels, sizes and options for all components"],
			"globalDefaultsButton"
		)
		this.htmlElement.appendChild(dialogButton.getHTMLElement())

		return this.htmlElement
	}

	public toJson(): SavedSettings {
		let saveSettings: SavedSettings = structuredClone(this.unknownSettings)
		const baseFontSize = this.baseFontSizeProperty.value.pt
		if (baseFontSize != baseFontSizeChoices[0].pt) {
			saveSettings.baseFontSize = baseFontSize
		}
		return saveSettings
	}

	/**
	 * Keeps the settings of a file that this version doesn't know. The base font size is set by
	 * {@link setBaseFontSizeFromJson}, the global defaults by {@link GlobalDefaults}.
	 */
	public fromJson(saveSettings: SavedSettings = {}) {
		const { baseFontSize, ...unknown } = saveSettings
		this.unknownSettings = structuredClone(unknown)
	}

	/** @param size in pt, the default if it is missing */
	public setBaseFontSizeFromJson(size: unknown) {
		const choice = baseFontSizeChoices.find((entry) => entry.pt === size) ?? baseFontSizeChoices[0]
		this.baseFontSizeProperty.updateValue(choice, true, false)
		setBaseFontSize(choice.pt)
	}
}
