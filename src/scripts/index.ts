/** Starts the app: creates its parts and connects them. Nothing else knows all of them. */

import { Canvas } from "./canvas/canvas"
import { listenToArrowKeys } from "./canvas/arrowKeys"
import { loadMathJax } from "./canvas/mathJax"
import { loadTextConverter } from "./canvas/textHelper"
import { createTools } from "./canvas/tools/createTools"
import { sizeOfFormula } from "./canvas/views/formulas"
import type { App } from "./commands/app"
import { Clipboard } from "./commands/clipboard"
import { Editor } from "./editor/editor"
import { Settings } from "./state/settings"
import { ViewSettings } from "./state/viewSettings"
import { ExportDialog } from "./ui/dialogs/exportDialog"
import { GlobalDefaultsDialog } from "./ui/dialogs/globalDefaultsDialog"
import { ImportDialog } from "./ui/dialogs/importDialog"
import { ImportReport } from "./ui/dialogs/importReport"
import { initHeader } from "./ui/header"
import { initLibrary } from "./ui/library"
import Panel from "./ui/panel/Panel.svelte"
import { PanelState } from "./ui/panel/panelState.svelte"
import { listenToShortcuts } from "./ui/shortcuts"
import { Tabs } from "./ui/tabs"
import { Tooltips } from "./ui/tooltips"
import { showWarning } from "./ui/warningToast"
import { mount } from "svelte"
import { version } from "../../package.json"

const settings = new Settings(window.matchMedia("(prefers-color-scheme: dark)").matches)
const view = new ViewSettings()
const editor: Editor = new Editor({ formula: sizeOfFormula, bounds: (id) => canvas.boundsOf(id) })
const canvas = new Canvas(document.querySelector<SVGSVGElement>("#canvas"), editor, view)

const app: App = {
	editor,
	canvas,
	...createTools(canvas),
	clipboard: new Clipboard((content) => tabs.send("clipboard", content)),
	page: {
		openLibrary: () => document.getElementById("addComponentButton").click(),
		openImport: (tab) => importDialog.open(tab),
		showSaveFile: (json) => exportDialog.exportJSON(json),
		showTikz: (code) => exportDialog.exportCircuiTikZ(code),
		showSvg: (parts) => exportDialog.exportSVG(parts),
		warn: showWarning,
	},
}

for (const element of document.getElementsByClassName("version")) {
	element.textContent = `v${version}`
}
initHeader(app, settings)
mount(Panel, {
	target: document.getElementById("properties"),
	props: { app, view, panel: new PanelState(app), tooltips: new Tooltips() },
})
new GlobalDefaultsDialog(app)
const exportDialog = new ExportDialog(view)
const importDialog = new ImportDialog(app, new ImportReport())
const tabs = new Tabs(app, view)

// The circuit can only be drawn with the fonts and MathJax
await Promise.all([loadMathJax(), document.fonts.load("1em Computer Modern Serif"), loadTextConverter()])
document.getElementById("loadingSpinner")?.classList.add("d-none")
initLibrary(app)
listenToShortcuts(app)
listenToArrowKeys(canvas)
tabs.open()
