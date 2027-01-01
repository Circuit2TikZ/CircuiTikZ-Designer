import type { Editor } from "../editor/editor.ts"
import type { Tool, Toolbox } from "../editor/toolbox.ts"
import type { AnyComponent } from "../model/kinds/components.ts"
import type { Clipboard } from "./clipboard.ts"

/** What the commands need from the page */
export interface Page {
	openLibrary(): void
	openImport(tab: "upload" | "paste"): void
	showSaveFile(json: string): void
	showTikz(code: string): void
	showSvg(): void
	warn(message: string): void
}

/** Everything that a command can work with. The page creates it, a test its own. */
export interface App {
	readonly editor: Editor
	readonly toolbox: Toolbox
	readonly selectTool: Tool
	readonly eraseTool: Tool
	/** Places new components with the mouse, one after the other. The function creates the next one. */
	place(create: () => AnyComponent): void
	readonly clipboard: Clipboard
	readonly page: Page
}
