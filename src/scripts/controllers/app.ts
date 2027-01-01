import { Clipboard } from "../commands/clipboard"
import type { App } from "../commands/app"
import {
	currentEditor,
	eraseTool,
	ExportController,
	ImportController,
	MainController,
	placeTool,
	selectTool,
	tools,
} from "../internal"
import { showWarning } from "../utils/warningToast"

/** What the commands work with: the open circuit, the tools and the dialogs */
export const app: App = {
	editor: currentEditor,
	toolbox: tools,
	selectTool,
	eraseTool,
	place: (create) => placeTool.place(create),
	clipboard: new Clipboard((content) => MainController.instance.sendBroadcastMessage("clipboard", content)),
	page: {
		openLibrary: () => document.getElementById("addComponentButton").click(),
		openImport: (tab) => ImportController.instance.open(tab),
		showSaveFile: (json) => ExportController.instance.exportJSON(json),
		showTikz: (code) => ExportController.instance.exportCircuiTikZ(code),
		showSvg: () => ExportController.instance.exportSVG(),
		warn: showWarning,
	},
}
