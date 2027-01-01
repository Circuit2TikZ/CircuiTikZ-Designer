/** Starts the app: creates its parts and connects them. Nothing else knows all of them. */

import { Canvas } from "./canvas/canvas"
import { listenToArrowKeys } from "./canvas/arrowKeys"
import { loadMathJax } from "./canvas/mathJax"
import { loadTextConverter } from "./canvas/textHelper"
import { createTools } from "./canvas/tools/createTools"
import { sizeOfLabel } from "./canvas/views/labelText"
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
import Library from "./ui/library/Library.svelte"
import { LibraryState } from "./ui/library/libraryState.svelte"
import Panel from "./ui/panel/Panel.svelte"
import { PanelState } from "./ui/panel/panelState.svelte"
import { listenToShortcuts } from "./ui/shortcuts"
import { Tabs } from "./ui/tabs"
import { initTooltips } from "./ui/tooltips"
import { showWarning } from "./ui/warningToast"
import { mount } from "svelte"
import { version } from "../../package.json"

const settings = new Settings(window.matchMedia("(prefers-color-scheme: dark)").matches)
const view = new ViewSettings()
const editor: Editor = new Editor({ label: sizeOfLabel, bounds: (id) => canvas.boundsOf(id) })
const canvas = new Canvas(document.querySelector<SVGSVGElement>("#canvas"), editor, view)

const app: App = {
	editor,
	canvas,
	...createTools(canvas),
	clipboard: new Clipboard((content) => tabs.send("clipboard", content)),
	page: {
		openLibrary: () => library.open(),
		showUsed: (entry) => library.addRecent(entry),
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
const library = new LibraryState(app, settings)
initHeader(app, settings, library)
initTooltips()
mount(Panel, {
	target: document.getElementById("properties"),
	props: { app, view, panel: new PanelState(app) },
})
new GlobalDefaultsDialog(app)
const exportDialog = new ExportDialog(view)
const importDialog = new ImportDialog(app, new ImportReport())
const tabs = new Tabs(app, view)

// The circuit can only be drawn with the fonts and MathJax
await Promise.all([loadMathJax(), document.fonts.load("1em Computer Modern Serif"), loadTextConverter()])
document.getElementById("loadingSpinner")?.classList.add("d-none")
mount(Library, { target: document.getElementById("library"), props: { library } })
listenToShortcuts(app)
listenToArrowKeys(canvas)
tabs.open()
