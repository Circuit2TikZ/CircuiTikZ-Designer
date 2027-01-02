import type { Editor } from "../editor/editor.ts"
import { exportTikz } from "../export/tikz.ts"
import { writeCircuit } from "../save/writeCircuit.ts"
import type { App } from "./app.ts"
import { removeComponents } from "./group.ts"
import { libraryEntry, placeEntry } from "./libraryEntries.ts"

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
			const { editor, clipboard, carryTool, page } = app
			carryTool.carry(() => {
				const { ids, warning } = clipboard.paste(editor)
				if (warning) page.warn(warning)
				return ids
			})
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
		icon: "polyline",
		shortcuts: ["w"],
		run: (app) => placeEntry(app, libraryEntry("shape:Wire")),
	},
} satisfies Record<string, Command>

/** The entries of the library with a shortcut */
const PLACING_SHORTCUTS: [shortcut: string, entry: string][] = [
	["g", "node:ground"],
	["alt+g", "node:tlground"],
	["r", "path:american resistor"],
	["alt+r", "path:european resistor"],
	["c", "path:capacitor"],
	["alt+c", "path:curved capacitor"],
	["l", "path:american inductor"],
	["alt+l", "path:cute inductor"],
	["d", "path:empty diode"],
	["b", "node:npn"],
	["alt+b", "node:pnp"],
	["n", "node:nmos"],
	["alt+n", "node:pmos"],
	["x", "node:plain crossing"],
	["alt+x", "node:jump crossing"],
	[".", "node:circ"],
	["alt+.", "node:ocirc"],
	["t", "shape:Text"],
]

/** Each one places a component */
export const placing: readonly Command[] = PLACING_SHORTCUTS.map(([shortcut, key]): Command => {
	const entry = libraryEntry(key)
	return { name: entry.name, shortcuts: [shortcut], run: (app) => placeEntry(app, entry) }
})

export const commands: Record<keyof typeof general, Command> = general

/** Each thing that has a name or a shortcut. If two have the same shortcut, the first one that is allowed gets it. */
export const allCommands: readonly Command[] = [...Object.values<Command>(general), ...placing]

/** Not while new components hang on the mouse: they would be saved or copied, or others would be selected */
const NOT_WHILE_CARRYING: ReadonlySet<Command> = new Set([
	commands.copy,
	commands.cut,
	commands.selectAll,
	commands.save,
	commands.open,
	commands.importCode,
	commands.exportTikz,
	commands.exportSvg,
	commands.openLibrary,
])

/** @returns whether it was allowed */
export function runCommand(app: App, command: Command): boolean {
	const isBlocked = app.toolbox.active === app.carryTool && NOT_WHILE_CARRYING.has(command)
	const isAllowed = !isBlocked && (command.isAllowed?.(app) ?? true)
	if (isAllowed) {
		command.run(app)
	}
	return isAllowed
}
