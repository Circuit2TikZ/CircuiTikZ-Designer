import type { Row } from "../rows.ts"

/**
 * Whether the body diode of a transistor is filled instead of only an outline. It always has the color of the symbol.
 * It only has an effect together with the option "bodydiode", so it isn't in the list of options of the symbols.
 */
export interface WithBodyDiode {
	readonly solidBodyDiode: boolean
}

/** In the options of the save file */
export const SOLID_BODY_DIODE = "diode/full"

/** @param hasDiode whether the body diode is drawn */
export const bodyDiodeTikz = ({ solidBodyDiode }: WithBodyDiode, hasDiode: boolean): string[] =>
	solidBodyDiode && hasDiode ? ["circuitikz/" + SOLID_BODY_DIODE] : []

/** @param hasDiode whether the body diode is drawn */
export const bodyDiodeRow = ({ solidBodyDiode }: WithBodyDiode, hasDiode: boolean): Row<WithBodyDiode> => ({
	type: "switch",
	id: "options:bodydiode_solid",
	category: "stroke",
	label: "solid body diode",
	value: solidBodyDiode,
	standard: false,
	disabled: !hasDiode,
	set: (on) => ({ solidBodyDiode: on === true }),
})
