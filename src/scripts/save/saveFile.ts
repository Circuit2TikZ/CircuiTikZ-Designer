/** A component in a save file. The other fields depend on its type. */
export interface SavedComponent {
	type: string
}

/** A save file of the current version */
export interface SaveFile {
	version: number
	/** What belongs to the circuit, but isn't a global default. Unknown settings are kept. */
	settings: { baseFontSize?: number } & Record<string, unknown>
	/** `\ctikzset` keys without "circuitikz/" and their values. Left out if there are none. */
	defaults?: Record<string, unknown>
	components: SavedComponent[]
}
