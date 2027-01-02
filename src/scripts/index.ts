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
import TabsDialog from "./ui/dialogs/TabsDialog.svelte"
import ExportDialog from "./ui/dialogs/ExportDialog.svelte"
import GlobalDefaultsDialog from "./ui/dialogs/GlobalDefaultsDialog.svelte"
import ImportDialog from "./ui/dialogs/ImportDialog.svelte"
import ImportReport from "./ui/dialogs/ImportReport.svelte"
import HelpDialog from "./ui/dialogs/HelpDialog.svelte"
import AboutDialog from "./ui/dialogs/AboutDialog.svelte"
import PhoneMessage from "./ui/dialogs/PhoneMessage.svelte"
import Header from "./ui/header/Header.svelte"
import Toolbar from "./ui/header/Toolbar.svelte"
import Library from "./ui/library/Library.svelte"
import { LibraryState } from "./ui/library/libraryState.svelte"
import Panel from "./ui/panel/Panel.svelte"
import { PanelState } from "./ui/panel/panelState.svelte"
import { listenToShortcuts } from "./ui/shortcuts"
import { SystemClipboard } from "./ui/systemClipboard"
import { Tabs } from "./ui/tabs"
import { recentColors } from "./ui/recentColors.svelte"
import Warning from "./ui/dialogs/Warning.svelte"
import { mount } from "svelte"

const settings = new Settings(window.matchMedia("(prefers-color-scheme: dark)").matches)
recentColors.connect(settings)
const view = new ViewSettings()
const editor: Editor = new Editor({ label: sizeOfLabel, bounds: (id) => canvas.boundsOf(id) })
const canvas = new Canvas(document.querySelector<SVGSVGElement>("#canvas"), editor, view)

const app: App = {
	editor,
	canvas,
	...createTools(canvas),
	clipboard: new Clipboard(),
	page: {
		openLibrary: () => library.open(),
		showUsed: (entry) => library.addRecent(entry),
		openImport: (tab) => importDialog.open(tab),
		showSaveFile: (json) => exportDialog.showJson(json),
		showTikz: (code) => exportDialog.showTikz(code),
		showSvg: (parts) => exportDialog.showSvg(parts),
		warn: (message) => warning.show(message),
	},
}

const library = new LibraryState(app, settings)
const systemClipboard = new SystemClipboard(app, (result) => importReport.show(result))
settings.subscribe(() => {
	document.documentElement.setAttribute("data-theme", settings.darkMode ? "dark" : "light")
})
document.getElementById("canvas").addEventListener("pointerdown", () => library.closeIfNarrow())
// While new components hang on the mouse, nothing else can be changed
const isCarrying = () => app.toolbox.active === app.carryTool
app.toolbox.subscribe(() => {
	// over the canvas, the mouse would go through it
	if (isCarrying()) library.closeIfNarrow()
	for (const id of ["header", "library", "properties"]) document.getElementById(id).inert = isCarrying()
})
mount(Header, {
	target: document.getElementById("header"),
	props: {
		app,
		settings,
		open(dialog) {
			if (dialog === "defaults") globalDefaults.open()
			else if (dialog === "about") aboutDialog.open()
			else if (dialog === "tabs") void tabsDialog.open()
			else helpDialog.open()
		},
	},
})
mount(Toolbar, { target: document.getElementById("toolbar"), props: { app, library, clipboard: systemClipboard } })
mount(Panel, {
	target: document.getElementById("properties"),
	props: { app, view, panel: new PanelState(app) },
})
/** Where the dialogs and other popups are */
const overlays = document.getElementById("overlays")
const warning = mount(Warning, { target: overlays })
const phoneMessage = mount(PhoneMessage, { target: overlays, props: { settings } })
const helpDialog = mount(HelpDialog, { target: overlays })
const aboutDialog = mount(AboutDialog, { target: overlays })
const globalDefaults = mount(GlobalDefaultsDialog, { target: overlays, props: { app } })
const exportDialog = mount(ExportDialog, { target: overlays, props: { view } })
const importReport = mount(ImportReport, {
	target: overlays,
	props: { retry: (text, format) => importDialog.retry(text, format) },
})
const importDialog = mount(ImportDialog, {
	target: overlays,
	props: { app, report: (result) => importReport.show(result) },
})
const tabs = new Tabs(app, view)
const tabsDialog = mount(TabsDialog, { target: overlays, props: { tabs } })

// The circuit can only be drawn with the fonts and MathJax
await Promise.all([loadMathJax(), document.fonts.load("1em Computer Modern Serif"), loadTextConverter()])
document.getElementById("loading").hidden = true
mount(Library, { target: document.getElementById("library"), props: { library } })
listenToShortcuts(app)
systemClipboard.listen()
listenToArrowKeys(canvas, isCarrying)
tabs.open()
phoneMessage.showOnPhone()
