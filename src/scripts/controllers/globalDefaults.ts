import { documentOptions } from "../ctikz/nodeDrawing"
import { isKnownDefault, tikzOption } from "../ctikz/optionSwitches"
import { currentEditor, OptionValue } from "../internal"

/**
 * The global defaults in a save file: `\ctikzset` keys without "circuitikz/" and their values, e.g.
 * `{"voltage": "american", "resistors/scale": 1.2}`. Only values that differ from CircuiTikZ's, with the package
 * options the app assumes (`documentOptions.package`), are in it.
 */
export type SavedDefaults = Record<string, unknown>

/**
 * The global defaults, which are part of the document. They are exported as one `\ctikzset` at the beginning of the picture and drawn
 * through `documentOptions.defaults`. A component's own options win over them.
 */
export class GlobalDefaults {
	private static _instance: GlobalDefaults
	public static get instance(): GlobalDefaults {
		if (!GlobalDefaults._instance) {
			GlobalDefaults._instance = new GlobalDefaults()
		}
		return GlobalDefaults._instance
	}

	private get values(): SavedDefaults {
		return currentEditor.document.settings.defaults
	}
	private set values(defaults: SavedDefaults) {
		currentEditor.document.updateSettings({ defaults })
	}

	private constructor() {}

	/** The value of a key, undefined if it has CircuiTikZ's default */
	public get(key: string): OptionValue | undefined {
		const value = this.values[key]
		return isOptionValue(value) ? value : undefined
	}

	/** @param value undefined for CircuiTikZ's default */
	public set(key: string, value: OptionValue | undefined) {
		const { [key]: _, ...others } = this.values
		this.values = value === undefined ? others : { ...this.values, [key]: value }
	}

	/**
	 * Whether the drawing and the export know a key and its value: a choice needs one of its values, other keys a
	 * boolean, a number or a string. The others are only kept.
	 */
	public static isKnown(key: string, value: unknown): value is OptionValue {
		return isKnownDefault(key, value)
	}

	/** Sets every key that this version knows to CircuiTikZ's default. The others are kept. */
	public clearKnown() {
		this.values = Object.fromEntries(
			Object.entries(this.values).filter(([key, value]) => !GlobalDefaults.isKnown(key, value))
		)
	}

	/** The known defaults as `\ctikzset` options, e.g. "voltage=american" */
	public ctikzset(): string[] {
		return Object.entries(this.values)
			.filter(([key, value]) => GlobalDefaults.isKnown(key, value))
			.map(([key, value]) => tikzOption(key, value as OptionValue, false))
	}

	public toJson(): SavedDefaults {
		return structuredClone(this.values)
	}

	/** Replaces all defaults */
	public fromJson(saved: unknown = {}) {
		this.values =
			typeof saved === "object" && saved !== null && !Array.isArray(saved) ?
				structuredClone(saved as SavedDefaults)
			:	{}
	}

	/** Called before the components are drawn again, when the defaults changed */
	public updateDrawing() {
		documentOptions.defaults = this.ctikzset().join(", ")
	}
}

function isOptionValue(value: unknown): value is OptionValue {
	return typeof value === "boolean" || typeof value === "number" || typeof value === "string"
}
