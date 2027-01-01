const THEME_KEY = "circuitikz-designer-theme"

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

	/** Calls the listener now and after each change */
	public subscribe(listener: () => void) {
		this.listeners.add(listener)
		listener()
	}
}
