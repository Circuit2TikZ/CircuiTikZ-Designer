import type { App } from "../../commands/app"
import { type LibraryEntry, libraryEntries, placeEntry } from "../../commands/libraryEntries"
import type { Settings } from "../../state/settings"

/** Without room for the library beside the canvas. It covers a part of it then. The same width is in app.css. */
const NARROW = "(max-width: 1199px)"

/** Whether the library is open, and what is done with it */
export class LibraryState {
	public isOpen = $state(false)
	public query = $state("")
	public recent = $state.raw<readonly LibraryEntry[]>([])
	/** The field of the search, while there is one */
	public input: HTMLInputElement | null = null
	private readonly narrow = window.matchMedia(NARROW)

	constructor(
		private readonly app: App,
		private readonly settings: Settings
	) {
		this.isOpen = !this.narrow.matches && settings.libraryOpen
		this.showRecent()
		this.narrow.addEventListener("change", ({ matches }) => {
			this.isOpen = !matches && settings.libraryOpen
		})
	}

	/** Starts a new search. @param focuses not after a touch: the keyboard of the screen would cover the library */
	public open(focuses = true) {
		this.app.toolbox.switchTo(this.app.selectTool)
		this.query = ""
		this.setOpen(true)
		// Svelte shows it in a microtask
		if (focuses) queueMicrotask(() => this.input?.focus())
	}

	public close() {
		// it would keep the focus, and get the shortcuts that are pressed next
		this.input?.blur()
		this.setOpen(false)
	}

	/** For a click outside of it */
	public closeIfNarrow() {
		if (this.narrow.matches && this.isOpen) this.close()
	}

	public place(entry: LibraryEntry, option?: string) {
		// neither the search nor the button may get the shortcuts that are pressed while it is placed
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
		this.closeIfNarrow()
		placeEntry(this.app, entry, option)
	}

	public addRecent(key: string) {
		this.settings.addRecent(key)
		this.showRecent()
	}

	private setOpen(isOpen: boolean) {
		this.isOpen = isOpen
		if (!this.narrow.matches) this.settings.libraryOpen = isOpen
	}

	private showRecent() {
		const entries = this.settings.recent.map((key) => libraryEntries.find((entry) => entry.key === key))
		// another version of the app can have others
		this.recent = entries.filter((entry) => entry !== undefined)
	}
}
