/** The types of the component list in src/generated/ctikz/library.ts */

export interface LibraryOption {
	/** the TikZ option, as it is exported */
	name: string
	displayName?: string
	/** pins which are only offered with this option, or not anymore */
	addPins?: string[]
	subPins?: string[]
}

/** Options of which only one can be active */
export interface LibraryChoice {
	displayName: string
	/** whether none of the options is a choice, too */
	selectNone: boolean
	options: LibraryOption[]
}

export interface LibraryComponent {
	type: "node" | "path"
	/** CircuiTikZ's name, e.g. "nmos" or "american resistor" */
	id: string
	name: string
	group: string
	fillable: boolean
	/** The names of the anchors that are offered as pins. The ends of a path component are not in the list. */
	pins: string[]
	options: LibraryOption[]
	choices: LibraryChoice[]
}

/** The pins of a component with the given options */
export function pinsOf(component: LibraryComponent, optionNames: string[]): string[] {
	const all = [...component.options, ...component.choices.flatMap((choice) => choice.options)]
	const active = all.filter((option) => optionNames.includes(option.name))
	const removed = new Set(active.flatMap((option) => option.subPins ?? []))
	const pins = [...component.pins, ...active.flatMap((option) => option.addPins ?? [])]
	return Array.from(new Set(pins)).filter((pin) => !removed.has(pin))
}
