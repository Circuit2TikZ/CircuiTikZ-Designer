import hotkeys from "hotkeys-js"
import type { App } from "../commands/app.ts"
import { allCommands, type Command, commands, runCommand } from "../commands/commands.ts"

/** How hotkeys-js writes a shortcut: for all systems, a key that doesn't exist on one is never pressed there. Alt is also Option. */
const keysOf = (shortcut: string): string =>
	shortcut.includes("mod") ? `${shortcut.replace("mod", "ctrl")},${shortcut.replace("mod", "command")}`
	: shortcut === "enter" ? "enter,num_enter"
	: shortcut

/** The commands by their shortcuts. The first one that is allowed gets it. */
function byShortcut(): Map<string, Command[]> {
	const result = new Map<string, Command[]>()
	for (const command of allCommands) {
		for (const shortcut of command.shortcuts ?? []) {
			result.set(shortcut, [...(result.get(shortcut) ?? []), command])
		}
	}
	return result
}

/** The browser has events of its own for them (systemClipboard.ts). They don't come if the key is taken here. */
const CLIPBOARD_COMMANDS: readonly Command[] = [commands.copy, commands.cut, commands.paste]

export function listenToShortcuts(app: App) {
	// Behind an open dialog only undo and redo work: "Del" on one of its buttons would delete the selection. In a popup,
	// Escape only closes it, and letters search in a list.
	const acceptsShortcuts = hotkeys.filter
	const popups = "#overlays, [aria-haspopup=listbox], [aria-haspopup][aria-expanded=true]"
	hotkeys.filter = (event) => {
		if (!acceptsShortcuts(event)) return false
		if (document.querySelector("[data-dialog-content]")) {
			return (event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())
		}
		return !(event.target as Element).closest?.(popups)
	}

	for (const [shortcut, candidates] of byShortcut()) {
		if (candidates.some((command) => CLIPBOARD_COMMANDS.includes(command))) continue
		hotkeys(keysOf(shortcut), () => {
			candidates.some((command) => runCommand(app, command))
			// Nothing of the browser, e.g. reloading the page. Only Enter is also for what has the focus.
			return candidates.includes(commands.finish) ? undefined : false
		})
	}
}
