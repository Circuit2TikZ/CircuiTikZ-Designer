import type { LibraryComponent } from "../ctikz/library.ts"
import type { Editor } from "../editor/editor.ts"
import { exportTikz } from "../export/tikz.ts"
import { rectangleKind } from "../model/kinds/rectangle.ts"
import { wireKind } from "../model/kinds/wire.ts"
import { writeCircuit } from "../save/writeCircuit.ts"
import type { App } from "./app.ts"
import { removeComponents } from "./group.ts"
import { createSymbol, librarySymbol } from "./place.ts"

/** Something that a button or a shortcut does */
export interface Command {
	/** As it is shown */
	readonly name: string
	/** The name of a Material symbol */
	readonly icon?: string
	/**
	 * E.g. "mod+shift+z" or "alt+g". "mod" is Control, and Command on a Mac. The first one is shown, the others do the
	 * same.
	 */
	readonly shortcuts?: readonly string[]
	/** Whether it does something at the moment. Always if it is missing. */
	isAllowed?(app: App): boolean
	run(app: App): void
}

const hasSelection = ({ editor }: App) => editor.selection.size > 0

/** Together one undo step */
const step = (action: (app: App) => void) => (app: App) => app.editor.step(() => action(app))

const removeSelected = (editor: Editor) => removeComponents(editor, editor.selection.ids)

const general = {
	rotateRight: {
		name: "Rotate 90° clockwise",
		icon: "rotate_right",
		shortcuts: ["mod+r"],
		isAllowed: ({ toolbox }) => Boolean(toolbox.active.rotate),
		run: ({ toolbox }) => toolbox.active.rotate?.(-90),
	},
	rotateLeft: {
		name: "Rotate 90° counterclockwise",
		icon: "rotate_left",
		shortcuts: ["mod+shift+r"],
		isAllowed: ({ toolbox }) => Boolean(toolbox.active.rotate),
		run: ({ toolbox }) => toolbox.active.rotate?.(90),
	},
	flipVertically: {
		name: "Flip vertically",
		icon: "flip",
		shortcuts: ["shift+x"],
		isAllowed: ({ toolbox }) => Boolean(toolbox.active.flip),
		run: ({ toolbox }) => toolbox.active.flip?.(true),
	},
	flipHorizontally: {
		name: "Flip horizontally",
		icon: "flip",
		shortcuts: ["shift+y"],
		isAllowed: ({ toolbox }) => Boolean(toolbox.active.flip),
		run: ({ toolbox }) => toolbox.active.flip?.(false),
	},
	selectAll: {
		name: "Select all",
		icon: "select_all",
		shortcuts: ["mod+a"],
		run: ({ editor }) => editor.selection.add(editor.document.components.map(({ id }) => id)),
	},

	undo: {
		name: "Undo",
		icon: "undo",
		shortcuts: ["mod+z"],
		run({ editor, toolbox }) {
			toolbox.active.closeStep?.()
			editor.history.undo()
		},
	},
	redo: {
		name: "Redo",
		icon: "redo",
		shortcuts: ["mod+y"],
		run({ editor, toolbox }) {
			toolbox.active.closeStep?.()
			editor.history.redo()
		},
	},

	copy: {
		name: "Copy",
		icon: "content_copy",
		shortcuts: ["mod+c"],
		isAllowed: hasSelection,
		run: ({ editor, clipboard }) => clipboard.copy(editor),
	},
	paste: {
		name: "Paste",
		icon: "content_paste",
		shortcuts: ["mod+v"],
		run(app) {
			const { editor, clipboard, selectTool, page } = app
			selectTool.cancel?.()
			let warning: string | null = null
			editor.step(() => (warning = clipboard.paste(editor)))
			if (warning) page.warn(warning)
		},
	},
	cut: {
		name: "Cut",
		icon: "content_cut",
		shortcuts: ["mod+x"],
		isAllowed: hasSelection,
		run: step(({ editor, clipboard }) => {
			clipboard.copy(editor)
			removeSelected(editor)
		}),
	},
	delete: {
		name: "Delete",
		icon: "delete",
		shortcuts: ["del", "backspace"],
		isAllowed: hasSelection,
		run: step(({ editor }) => removeSelected(editor)),
	},

	save: {
		name: "Save",
		icon: "save",
		shortcuts: ["mod+s"],
		run: ({ editor, page }) => page.showSaveFile(JSON.stringify(writeCircuit(editor.document), null, 4)),
	},
	open: {
		name: "Open",
		icon: "folder_open",
		shortcuts: ["mod+o"],
		run: ({ page }) => page.openImport("upload"),
	},
	importCode: {
		name: "Import code",
		icon: "content_paste_go",
		shortcuts: ["mod+shift+o"],
		run: ({ page }) => page.openImport("paste"),
	},
	exportTikz: {
		name: "Export CircuiTikZ code",
		icon: "code",
		shortcuts: ["mod+e"],
		run: ({ editor, page }) => page.showTikz(exportTikz(editor.document, editor.measure)),
	},
	exportSvg: {
		name: "Export SVG",
		icon: "image",
		shortcuts: ["mod+shift+e"],
		run({ editor, selectTool, canvas, page }) {
			selectTool.cancel?.()
			editor.selection.clear()
			page.showSvg(canvas.parts)
		},
	},

	select: {
		name: "Select",
		icon: "arrow_selector_tool",
		shortcuts: ["esc"],
		run: ({ toolbox, selectTool }) => toolbox.switchTo(selectTool),
	},
	erase: {
		name: "Erase",
		icon: "ink_eraser",
		// the keys of "Delete", which comes first if something is selected
		shortcuts: ["del", "backspace"],
		run: ({ toolbox, eraseTool }) => toolbox.switchTo(eraseTool),
	},
	finish: {
		name: "Finish",
		shortcuts: ["enter"],
		isAllowed: ({ toolbox }) => Boolean(toolbox.active.finish),
		run: ({ toolbox }) => toolbox.active.finish?.(),
	},
	openLibrary: {
		name: "Add component",
		icon: "add",
		shortcuts: ["q"],
		run: ({ page }) => page.openLibrary(),
	},
	fitView: {
		name: "Show everything",
		icon: "fit_screen",
		run: ({ canvas }) => canvas.fitView(),
	},
	resetView: {
		name: "Reset the view",
		icon: "home",
		run: ({ canvas }) => canvas.resetView(),
	},
	placeWire: {
		name: "Wire",
		shortcuts: ["w"],
		run: ({ placeTool }) => placeTool.place(() => wireKind.create("none")),
	},
	placeText: {
		name: "Text",
		shortcuts: ["t"],
		run: ({ placeTool }) => placeTool.place(() => rectangleKind.create(true)),
	},
} satisfies Record<string, Command>

/** The components with a shortcut */
const COMPONENT_SHORTCUTS: [shortcut: string, type: LibraryComponent["type"], id: string][] = [
	["g", "node", "ground"],
	["alt+g", "node", "tlground"],
	["r", "path", "american resistor"],
	["alt+r", "path", "european resistor"],
	["c", "path", "capacitor"],
	["alt+c", "path", "curved capacitor"],
	["l", "path", "american inductor"],
	["alt+l", "path", "cute inductor"],
	["d", "path", "empty diode"],
	["b", "node", "npn"],
	["alt+b", "node", "pnp"],
	["n", "node", "nmos"],
	["alt+n", "node", "pmos"],
	["x", "node", "plain crossing"],
	["alt+x", "node", "jump crossing"],
	[".", "node", "circ"],
	["alt+.", "node", "ocirc"],
]

const placing = COMPONENT_SHORTCUTS.map(([shortcut, type, id]): Command => {
	const symbol = librarySymbol(type, id)
	return {
		name: symbol.name,
		shortcuts: [shortcut],
		run: ({ placeTool }) => placeTool.place(() => createSymbol(symbol)),
	}
})

export const commands: Record<keyof typeof general, Command> = general

/** Each thing that has a name or a shortcut. If two have the same shortcut, the first one that is allowed gets it. */
export const allCommands: readonly Command[] = [...Object.values<Command>(general), ...placing]

/** @returns whether it was allowed */
export function runCommand(app: App, command: Command): boolean {
	const isAllowed = command.isAllowed?.(app) ?? true
	if (isAllowed) {
		command.run(app)
	}
	return isAllowed
}
