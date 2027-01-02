/** How the circuit is shown. Saved with the browser tab, but not in files, and not part of undo. */
export interface ViewValues {
	readonly gridVisible: boolean
	/** The distance between the major lines of the grid */
	readonly majorGridSizecm: number
	/** How many minor lines there are for each major one */
	readonly majorGridSubdivisions: number
	readonly designName: string
}

export const DEFAULT_VIEW: ViewValues = {
	gridVisible: true,
	majorGridSizecm: 1,
	majorGridSubdivisions: 4,
	designName: "",
}

export class ViewSettings {
	private current = DEFAULT_VIEW
	private readonly listeners = new Set<(values: ViewValues) => void>()

	public get values(): ViewValues {
		return this.current
	}

	public update(values: Partial<ViewValues>) {
		this.current = { ...this.current, ...values }
		this.listeners.forEach((listener) => listener(this.current))
	}

	/**
	 * Calls the listener now and after each change. So it is also a store for Svelte.
	 *
	 * @returns a function that ends it
	 */
	public subscribe(listener: (values: ViewValues) => void): () => void {
		this.listeners.add(listener)
		listener(this.current)
		return () => this.listeners.delete(listener)
	}
}
