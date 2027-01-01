import type { App } from "../commands/app"
import { type Command, commands, runCommand } from "../commands/commands"
import type { Settings } from "../state/settings"
import type { LibraryState } from "./library/libraryState.svelte"

const BUTTONS: [id: string, command: Command][] = [
	["exportCircuiTikZButton", commands.exportTikz],
	["exportSVGButton", commands.exportSvg],
	["saveButton", commands.save],
	["loadButton", commands.open],
	["undoButton", commands.undo],
	["redoButton", commands.redo],
	["fitViewButton", commands.fitView],
	["resetViewButton", commands.resetView],
]

/** The buttons for files, undo and tools, and the switch for the dark mode */
export function initHeader(app: App, settings: Settings, library: LibraryState) {
	for (const [id, command] of BUTTONS) {
		document.getElementById(id).addEventListener("click", () => runCommand(app, command), { passive: true })
	}
	initToolButtons(app)
	document.getElementById("addComponentButton").addEventListener("click", ({ pointerType }: PointerEvent) => {
		if (library.isOpen) library.close()
		else library.open(pointerType !== "touch")
	})
	document.getElementById("canvas").addEventListener("pointerdown", () => library.closeIfNarrow())

	const darkMode = document.getElementById("darkModeSwitch") as HTMLInputElement
	darkMode.addEventListener("change", () => (settings.darkMode = darkMode.checked))
	settings.subscribe(() => {
		darkMode.checked = settings.darkMode
		document.documentElement.setAttribute("data-bs-theme", settings.darkMode ? "dark" : "light")
	})
}

function initToolButtons(app: App) {
	const { toolbox, selectTool, eraseTool, placeTool } = app
	const [select, wire, erase] = ["modeDragPan", "modeDrawLine", "modeEraser"].map((id) => document.getElementById(id))
	select.addEventListener("click", () => toolbox.switchTo(selectTool))
	wire.addEventListener("click", () => runCommand(app, commands.placeWire))
	erase.addEventListener("click", () => toolbox.switchTo(eraseTool))
	toolbox.subscribe((active) => {
		const placesWire = active === placeTool && placeTool.component?.kind === "wire"
		wire.classList.toggle("selected", placesWire)
		erase.classList.toggle("selected", active === eraseTool)
		select.classList.toggle("selected", active !== eraseTool && !placesWire)
	})
}
