import type { LabelFont } from "../ctikz/annotations.ts"
import { type DocumentFontSize, labelFontOf } from "./fontSizes.ts"
import { type Defaults, pathSettingsOf } from "./globalDefaults.ts"
import type { Measure } from "./measure.ts"

/** The global defaults that aren't options of the drawing code: the code of the app reads them */
export interface PathSettings {
	/** "european", "american", "straight" or "raised" */
	voltages: string
	/** `voltage dir`: "noold", "old", "RP" or "EF" */
	voltageConvention: string
	/** `label/align`: "smart", "rotate" or "straight" */
	labelOrientation: string
}

/** What the drawing of a component needs besides its own data. Everything else comes from `documentOptions`. */
export interface Surroundings {
	settings: PathSettings
	/** \normalsize of the document */
	font: LabelFont
	measure: Pick<Measure, "formula">
}

/** @param circuit what is saved of its settings */
export const surroundingsOf = (
	circuit: { readonly defaults: Defaults; readonly baseFontSize: DocumentFontSize },
	measure: Surroundings["measure"]
): Surroundings => ({
	settings: pathSettingsOf(circuit.defaults),
	font: labelFontOf(circuit.baseFontSize),
	measure,
})
