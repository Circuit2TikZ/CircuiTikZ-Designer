const THEME_KEY = "circuitikz-designer-theme"
const LIBRARY_KEY = "circuitikz-designer-library"
const RECENT_KEY = "circuitikz-designer-recent"
const PHONE_MESSAGE_KEY = "circuitikz-designer-phone-message"
const MAX_RECENT = 6

/** The settings of the app, the same for all circuits. Saved in the browser. */
export class Settings {
	private isDark: boolean
	private readonly listeners = new Set<() => void>()

	/** @param prefersDark whether the system uses a dark theme, until the user chooses one here */
	constructor(prefersDark: boolean) {
		const saved = localStorage.getItem(THEME_KEY)
		this.isDark = saved ? saved === "dark" : prefersDark
	}

	public get darkMode(): boolean {
		return this.isDark
	}
	public set darkMode(darkMode: boolean) {
		this.isDark = darkMode
		localStorage.setItem(THEME_KEY, darkMode ? "dark" : "light")
		this.listeners.forEach((listener) => listener())
	}

	/** Whether the library stays open beside the canvas */
	public get libraryOpen(): boolean {
		return localStorage.getItem(LIBRARY_KEY) !== "closed"
	}
	public set libraryOpen(isOpen: boolean) {
		localStorage.setItem(LIBRARY_KEY, isOpen ? "open" : "closed")
	}

	/** Whether the user has closed the message that the app isn't made for phones */
	public get phoneMessageSeen(): boolean {
		return localStorage.getItem(PHONE_MESSAGE_KEY) === "seen"
	}
	public set phoneMessageSeen(isSeen: boolean) {
		localStorage.setItem(PHONE_MESSAGE_KEY, isSeen ? "seen" : "")
	}

	/** The keys of the entries of the library that were used last, the newest first */
	public get recent(): readonly string[] {
		// one per line
		return localStorage.getItem(RECENT_KEY)?.split("\n") ?? []
	}
	public addRecent(key: string) {
		const keys = [key, ...this.recent.filter((each) => each !== key)]
		localStorage.setItem(RECENT_KEY, keys.slice(0, MAX_RECENT).join("\n"))
	}

	/**
	 * Calls the listener now and after each change
	 *
	 * @returns a function that ends it
	 */
	public subscribe(listener: () => void): () => void {
		this.listeners.add(listener)
		listener()
		return () => this.listeners.delete(listener)
	}
}
