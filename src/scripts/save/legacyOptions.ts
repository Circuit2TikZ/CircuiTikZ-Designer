/**
 * The option names in save files of version 0.1. These files have the label of an option in the properties panel if
 * there was one, otherwise the CircuiTikZ option. FROZEN: files with these names exist, so never change or remove an
 * entry, also not when a label or CircuiTikZ changes. tests/save checks it with the names of all releases.
 *
 * No imports, so the tests can load this file without a browser.
 */

export type OptionValue = boolean | number | string

/** A CircuiTikZ key without "circuitikz/" and its value, e.g. ["tripoles/hemt/source arrow", -1]. */
export type OptionKey = [key: string, value: OptionValue]

/** The options of a component in a save file since version 2: CircuiTikZ keys without "circuitikz/" and their values */
export type SavedOptions = Record<string, OptionValue>

const LABELS: Record<string, OptionKey> = {
	"Add async SR": ["add async SR", true],
	"Dot on not Q": ["dot on notQ", true],
	"IEEE circle": ["tripoles/european not symbol", "ieee circle"],
	"Rotated instruments": ["rotated instruments", true],
	"Rotated numbers": ["rotated numbers", true],
	"bare": ["bipoles/tline/bare", true],
	"circle": ["tripoles/european not symbol", "circle"],
	"compact style": ["thyristor style", "compact"],
	"direct style": ["european xnor style", "direct"],
	"dot": ["sparkgap/dot", true],
	"gate end arrow": ["gto gate end arrow", "latexslim"],
	"inline": ["quadpoles style", "inline"],
	"invert left": ["double bipole L invert", true],
	"invert right": ["double bipole R invert", true],
	"lissajous": ["bipoles/oscope/waveform", "lissajous"],
	"no dots": ["bipoles/wfuse/dots", false],
	"no fill": ["bipoles/currtap/fill", "none"],
	"none": ["bipoles/oscope/waveform", "none"],
	"rounded caps": ["transistors/rounded caps", true],
	"roundy shape": ["american or shape", "roundy"],
	"sin": ["bipoles/oscope/waveform", "sin"],
	"source arrow": ["tripoles/hemt/source arrow", 1],
	"source arrow reversed": ["tripoles/hemt/source arrow", -1],
	"split gate": ["tripoles/hemt/split gate", true],
	"square": ["bipoles/oscope/waveform", "square"],
	"straight whiskers": ["diode straight whiskers", true],
	"triangle": ["bipoles/oscope/waveform", "triangle"],
	"two lines": ["twolineschoke", true],
	"zero": ["bipoles/oscope/waveform", "zero"],
}

/** Labels that mean something else for one component. */
const COMPONENT_LABELS: Record<string, Record<string, OptionKey>> = {
	// until v0.7.5, CircuiTikZ draws the same with both
	mixer: { boxed: ["box", true] },
	sparkgap: { circle: ["sparkgap/circle", true] },
}

/** Options that CircuiTikZ draws like without them: older versions offered them, files of version 2 don't have them */
const NO_EFFECT: Record<string, string[]> = {
	pigfetebulk: ["solderdot"],
}

/** Split a CircuiTikZ option, e.g. "circuitikz/tripoles/hemt/source arrow=-1". No value means true. */
export function parseOption(option: string): OptionKey {
	// always matches
	const [, key, value] = /^(?:circuitikz\/)?([^=]*)(?:=(.*))?$/s.exec(option)!
	if (value === undefined || value === "true") return [key, true]
	if (value === "false") return [key, false]
	// digits with a zero at the start are a text: `tjumper connections=01`
	return [key, /^[-+]?(\d+\.?\d*|\.\d+)$/.test(value) && !/^0\d/.test(value) ? Number(value) : value]
}

/**
 * @param id the component, e.g. "nmos"
 * @param name an entry of `options` in a file of version 0.1
 * @returns null if the option has no effect
 */
export function legacyOption(id: string, name: string): OptionKey | null {
	if (NO_EFFECT[id]?.includes(name)) return null
	const labels = Object.hasOwn(COMPONENT_LABELS, id) ? COMPONENT_LABELS[id] : {}
	if (Object.hasOwn(labels, name)) return labels[name]
	return Object.hasOwn(LABELS, name) ? LABELS[name] : parseOption(name)
}
