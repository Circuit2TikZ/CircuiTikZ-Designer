import * as SVG from "@svgdotjs/svg.js"
import { Button as _bootstrapButton, Collapse as _bootstrapCollapse, Offcanvas, Tooltip, Modal } from "bootstrap"
import "../utils/impSVGNumber"
import { waitForElementLoaded } from "../utils/domWatcher"
import hotkeys from "hotkeys-js"
import { LIBRARY, PRESETS } from "../../generated/ctikz/library"
import { type LibraryPreset, presetOptions } from "../ctikz/library"
import { setTypesetter } from "../ctikz/texts"
import { typesetText } from "../utils/typeset"
import { createThumbnail } from "../utils/symbolDrawing"
import { writeCircuit } from "../save/writeCircuit"
import { version } from "../../../package.json"
// MathJax is bundled with the app. This is the variant with all TeX extensions included: the synchronous
// tex2svg() used for the labels can't wait for the lazily loaded extensions of the plain tex-svg.js.
import mathJaxUrl from "mathjax/es5/tex-svg-full.js?url"

import {
	CanvasController,
	ExportController,
	GlobalDefaultsDialog,
	SelectionController,
	SaveController,
	ImportController,
	ImportReportController,
	Undo,
	CopyPaste,
	PropertyController,
	CircuitComponent,
	componentViews,
	currentEditor,
	ComponentPlacer,
	NodeSymbolComponent,
	PathSymbolComponent,
	WireComponent,
	ComponentSymbol,
	ComponentSaveObject,
	EraseController,
	RectangleComponent,
	EllipseComponent,
	defaultStroke,
	PolygonComponent,
	GroupSaveObject,
	memorySizeOf,
	SaveFileFormat,
	emtpySaveState,
	currentSaveVersion,
	isNewerSaveVersion,
	loadTextConverter,
	TextProperty,
	PathLineComponent,
	completeMathJaxRanges,
} from "../internal"

type TabState = {
	id: number
	open: string
	data: SaveFileFormat
	settings: CanvasSettings
	designName?: string
}

export type MessageData = {
	type: string
	from: number
	payload?: any
}

export type CanvasSettings = {
	gridVisible?: boolean
	majorGridSizecm?: number
	majorGridSubdivisions?: number
	viewBox?: SVG.Box
	viewZoom?: number
}

export enum Modes {
	DRAG_PAN,
	COMPONENT,
	ERASE,
}

// TODO Test
// TODO redo comments

export class MainController {
	private static _instance: MainController
	public static get instance(): MainController {
		if (!MainController._instance) {
			MainController._instance = new MainController()
		}
		return MainController._instance
	}

	// controllers
	canvasController: CanvasController

	symbols: ComponentSymbol[]

	public darkMode = true
	private darkModeLast = true
	private currentTheme = "dark"

	private tabID = -1
	/** Whether the entry of this browser tab in the database is marked as open */
	private isTabOpen = true
	private tabSaveTimer: number

	mode = Modes.DRAG_PAN

	private modeSwitchButtons = {
		modeDragPan: null,
		modeDrawLine: null,
		modeEraser: null,
	}

	initPromise: Promise<any>
	isInitDone: boolean = false

	/** Contains also the component that is being placed. Usually, {@link placedComponents} is what you need. */
	public get circuitComponents(): CircuitComponent[] {
		const placing = ComponentPlacer.instance.component
		return placing ? [...componentViews.all, placing] : componentViews.all
	}

	/** Everything that belongs to the circuit, without the component that is being placed: it could have no points yet */
	public get placedComponents(): CircuitComponent[] {
		return componentViews.all
	}

	static appVersion = "0.0.0"

	isMac = false
	selectionController: SelectionController

	broadcastChannel: BroadcastChannel

	public designName: TextProperty

	private db: IDBDatabase

	/**
	 * Init the app.
	 */
	private constructor() {
		MainController._instance = this
		this.isMac = window.navigator.userAgent.toUpperCase().indexOf("MAC") >= 0
		this.broadcastChannel = new BroadcastChannel("circuitikz-designer")

		// dark mode init
		const htmlElement = document.documentElement
		const switchElement = document.getElementById("darkModeSwitch") as HTMLInputElement
		const defaultTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
		this.currentTheme = localStorage.getItem("circuitikz-designer-theme") || defaultTheme
		htmlElement.setAttribute("data-bs-theme", this.currentTheme)
		this.darkModeLast = false
		this.darkMode = this.currentTheme === "dark"
		switchElement.checked = this.darkMode

		let mathJaxPromise = this.loadMathJax()
		let canvasPromise = this.initCanvas()
		this.symbols = LIBRARY.map((component) => new ComponentSymbol(component))
		let fontPromise = Promise.all([document.fonts.load("1em Computer Modern Serif"), loadTextConverter()])

		MainController.appVersion = version
		document.addEventListener("DOMContentLoaded", () => {
			for (const element of document.getElementsByClassName("version")) {
				element.textContent = "v" + version
			}
		})

		const fileExportName = document.getElementById("exportModalFileBasename") as HTMLInputElement
		this.designName = new TextProperty("Design Name", "")
		this.designName.addChangeListener(() => {
			document.title = this.designName.value + (this.designName.value ? " - " : "") + "CircuiTikZ Designer"
			fileExportName.placeholder =
				MainController.instance.designName.value.replace(/[^a-z0-9]/gi, "_") || "Circuit"

			let tabsObjectStore = MainController.instance.db.transaction("tabs", "readwrite").objectStore("tabs")
			tabsObjectStore.get(this.tabID).onsuccess = function (event) {
				const data = (event.target as IDBRequest).result as TabState
				data.designName = MainController.instance.designName.value
				tabsObjectStore.put(data)
				MainController.instance.sendBroadcastMessage("update")
			}
		})

		this.initModeButtons()

		this.updateTooltips()

		// init exporting
		ExportController.instance
		const exportCircuiTikZButton: HTMLButtonElement = document.getElementById(
			"exportCircuiTikZButton"
		) as HTMLButtonElement
		exportCircuiTikZButton.addEventListener(
			"click",
			ExportController.instance.exportCircuiTikZ.bind(ExportController.instance),
			{
				passive: true,
			}
		)

		const exportSVGButton: HTMLButtonElement = document.getElementById("exportSVGButton") as HTMLButtonElement
		exportSVGButton.addEventListener("click", ExportController.instance.exportSVG.bind(ExportController.instance), {
			passive: true,
		})

		// init save and load
		SaveController.instance
		const saveButton: HTMLButtonElement = document.getElementById("saveButton") as HTMLButtonElement
		saveButton.addEventListener("click", SaveController.instance.save.bind(SaveController.instance), {
			passive: true,
		})

		const loadButton: HTMLButtonElement = document.getElementById("loadButton") as HTMLButtonElement
		loadButton.addEventListener("click", SaveController.instance.load.bind(SaveController.instance), {
			passive: true,
		})

		// Construct the import controllers now so the Load modal and the report are wired before
		// the first import.
		ImportController.instance
		ImportReportController.instance

		canvasPromise.then(() => {
			EraseController.instance
			SelectionController.instance
			PropertyController.instance
			ComponentPlacer.instance
		})
		this.initPromise = Promise.all([canvasPromise, mathJaxPromise, fontPromise]).then(() => {
			document.getElementById("loadingSpinner")?.classList.add("d-none")
			this.initAddComponentOffcanvas()
			this.initShortcuts()

			// Prevent "normal" browser menu
			document
				.getElementById("canvas")
				.addEventListener("contextmenu", (evt) => evt.preventDefault(), { passive: false })

			this.addSaveStateManagement()

			document
				.getElementById("globalDefaultsButton")
				.addEventListener("click", () => GlobalDefaultsDialog.instance.open())

			const htmlElement = document.documentElement
			const switchElement = document.getElementById("darkModeSwitch") as HTMLInputElement
			switchElement.addEventListener("change", function () {
				if ((MainController.instance.darkMode = switchElement.checked)) {
					htmlElement.setAttribute("data-bs-theme", "dark")
					localStorage.setItem("circuitikz-designer-theme", "dark")
				} else {
					htmlElement.setAttribute("data-bs-theme", "light")
					localStorage.setItem("circuitikz-designer-theme", "light")
				}
				MainController.instance.updateTheme()
			})
			MainController.instance.updateTheme()
			PropertyController.instance.update()
			this.isInitDone = true
		})
	}

	private tooltips = new Map<Element, Tooltip>()
	private tooltipsAreManual: boolean
	/** Creates the tooltips of new elements and removes the ones of elements that are gone */
	public updateTooltips() {
		const isMobile = window.matchMedia("only screen and (max-width: 760px)").matches
		for (const [element, tooltip] of this.tooltips) {
			// Not the others: Bootstrap throws an error if a tooltip is disposed while it fades out
			if (!element.isConnected || isMobile !== this.tooltipsAreManual) {
				tooltip.dispose()
				this.tooltips.delete(element)
			}
		}
		this.tooltipsAreManual = isMobile
		for (const element of document.querySelectorAll(
			'[data-bs-toggle="tooltip"],[data-bs-toggle-second="tooltip"]'
		)) {
			if (!this.tooltips.has(element)) {
				const tooltip = new Tooltip(element, {
					fallbackPlacements: [], //always show them exactly where defined
					...(isMobile ? { trigger: "manual" } : { delay: { show: 1000, hide: 0 } }),
				})
				this.tooltips.set(element, tooltip)
			}
		}
	}

	/** Loads MathJax, which is used for the labels */
	private async loadMathJax() {
		var promise = new Promise((resolve, reject) => {
			if (!("MathJax" in window)) {
				;(window as any).MathJax = {
					tex: {
						inlineMath: { "[+]": [["$", "$"]] },
					},
				}
			}
			var script = document.createElement("script")
			script.src = mathJaxUrl
			document.head.appendChild(script)

			script.addEventListener(
				"load",
				function () {
					completeMathJaxRanges()
					setTypesetter(typesetText)
					resolve("")
				},
				false
			)
			script.addEventListener(
				"error",
				function () {
					reject(new Error("MathJax could not be loaded"))
				},
				false
			)
		})
		return promise
	}

	/**
	 * handle tabs and save state management
	 */
	private addSaveStateManagement() {
		// remove old localStorage data
		localStorage.removeItem("currentProgress")
		localStorage.removeItem("circuit2tikz-designer-grid")
		localStorage.removeItem("circuitikz-designer-grid")
		localStorage.removeItem("circuitikz-designer-saveState")
		sessionStorage.removeItem("circuitikz-designer-tabID")

		const defaultSettings: CanvasSettings = {}

		const IDBrequest = indexedDB.open("circuitikz-designer-db", 1)
		IDBrequest.onerror = function (event) {
			console.error("IndexedDB error")
			console.error(event)
		}
		IDBrequest.onupgradeneeded = function (event) {
			MainController.instance.db = (event.target as IDBOpenDBRequest).result
			if (!MainController.instance.db.objectStoreNames.contains("tabs")) {
				const objectStore = MainController.instance.db.createObjectStore("tabs", { keyPath: "id" })
				objectStore.createIndex("open", "open", { unique: false })
			}
		}
		IDBrequest.onsuccess = function (event) {
			MainController.instance.db = (event.target as IDBOpenDBRequest).result

			window.addEventListener("visibilitychange", (ev) => {
				if (document.visibilityState == "hidden") {
					MainController.instance.saveCurrentState(false)
				}
			})

			window.addEventListener("beforeunload", (ev) => {
				MainController.instance.saveCurrentState()
			})

			let tabsObjectStore = MainController.instance.db.transaction("tabs", "readwrite").objectStore("tabs")

			// the URL of the current page
			var url = new URL(window.location.href)
			// check if a tabID is requested in the URL, otherwise use the first closed tab
			var requestedID = parseInt(url.searchParams.get("tabID"))

			tabsObjectStore.getAll().onsuccess = function (event) {
				let allTabs: TabState[] = (event.target as IDBRequest).result

				// This app would overwrite or delete the circuit of a newer app, so it uses another tab instead.
				const isNewer = (tab: TabState) => isNewerSaveVersion(tab?.data?.version)
				if (isNewer(allTabs.find((tab) => tab.id == requestedID))) {
					alert(
						"This tab was saved with a newer version of the app. Reload the page or update the app to open it."
					)
					requestedID = NaN
				}

				if (Number.isNaN(requestedID)) {
					// no tabID is requested in the URL, so we need to find the first closed tab
					requestedID = allTabs.findIndex((tab) => tab.open == "false" && !isNewer(tab))

					if (requestedID < 0) {
						// no closed tab found, use the next available ID
						requestedID = 0
						while (allTabs.find((tab) => tab.id == requestedID)) {
							requestedID++
						}
					}
				}

				let requestedTab = allTabs.find((tab) => tab.id == requestedID)
				if (requestedTab) {
					// if the requested tab is closed, open it
					requestedTab.open = "true"
					MainController.instance.tabID = requestedTab.id
					MainController.instance.designName.updateValue(requestedTab.designName ?? "", true, true)
					CanvasController.instance.setSettings(requestedTab.settings)
					SaveController.instance.loadFromJSON(requestedTab.data)
					tabsObjectStore.put(requestedTab).onsuccess = (event) => {
						MainController.instance.sendBroadcastMessage("update")
					}
				} else {
					// requested tab not found, so we create a new one
					const newEntry: TabState = {
						id: requestedID,
						open: "true",
						data: emtpySaveState,
						settings: defaultSettings,
					}
					MainController.instance.tabID = requestedID
					// the empty canvas, so that the first change can be undone
					Undo.addState()
					tabsObjectStore.add(newEntry).onsuccess = (event) => {
						// as soon as the tab is created and saved in the db, we can notify the other tabs
						MainController.instance.sendBroadcastMessage("update")
					}
				}
			}
		}

		//settings modal
		const settingsModalEl = document.getElementById("tabManagementModal") as HTMLDivElement
		const settingsTableBody = document.getElementById("tabManagementTableBody") as HTMLTableSectionElement

		settingsModalEl.addEventListener("show.bs.modal", (event) => {
			this.saveCurrentState(false)
			let tabsObjectStoreRead = MainController.instance.db.transaction("tabs").objectStore("tabs")

			tabsObjectStoreRead.getAll().onsuccess = function (event) {
				settingsTableBody.innerHTML = ""

				const currentData = (event.target as IDBRequest).result as TabState[]

				let totalSize = 0

				for (let i = 0; i < currentData.length; i++) {
					const tabData = currentData[i]
					let row = settingsTableBody.appendChild(document.createElement("tr"))
					row.classList.add("text-end")
					let cell1 = row.appendChild(document.createElement("td"))
					cell1.innerText = tabData.designName || "" + i
					let cell2 = row.appendChild(document.createElement("td"))
					cell2.innerText = countComponents(tabData.data.components) + ""
					let cell3 = row.appendChild(document.createElement("td"))
					let size = memorySizeOf(tabData.data)
					totalSize += size
					cell3.innerText = sizeString(size)
					let cell4 = row.appendChild(document.createElement("td"))
					if (tabData.open == "false") {
						let openButton = cell4.appendChild(document.createElement("button"))
						openButton.classList.add("btn", "btn-primary", "me-2")
						openButton.innerText = "Open"
						openButton.addEventListener("click", () => {
							// set the data in the object store to open
							let allOpen = true
							for (let index = 0; index < tabData.id; index++) {
								// current data will not be stale since the tab management gets updated immediately when something changes
								let current = currentData.find((tab) => tab.id == index)
								if (current) {
									allOpen = allOpen && current.open == "true"
								} else {
									allOpen = false
								}
							}
							if (allOpen) {
								// if possible, don't use the tabID parameter
								window.open(".", "_blank")
							} else {
								window.open(".?tabID=" + tabData.id, "_blank")
							}
						})

						let deleteButton = cell4.appendChild(document.createElement("button"))
						deleteButton.classList.add("btn", "btn-danger", "material-symbols-outlined")
						deleteButton.innerText = "delete"
						deleteButton.addEventListener("click", () => {
							let tabsObjectStore = MainController.instance.db
								.transaction("tabs", "readwrite")
								.objectStore("tabs")
							tabsObjectStore.delete(tabData.id).onsuccess = function () {
								settingsModalEl.dispatchEvent(new Event("show.bs.modal"))
								MainController.instance.sendBroadcastMessage("update")
							}
						})
					} else {
						if (tabData.id == MainController.instance.tabID) {
							let infoButton = cell4.appendChild(document.createElement("button"))
							infoButton.classList.add("btn")
							infoButton.innerText = "This tab"
							infoButton.disabled = true
							let _ = [cell1, cell2, cell3, cell4].forEach((cell) => {
								cell.classList.add("bg-primary")
							})
						} else {
							let closeButton = cell4.appendChild(document.createElement("button"))
							closeButton.classList.add("btn", "btn-primary")
							closeButton.innerText = "Highlight tab"
							closeButton.addEventListener("click", () => {
								// send a message to the broadcast channel to show the tab
								MainController.instance.sendBroadcastMessage("show", tabData.id)
							})
						}
					}
				}
				let row = settingsTableBody.appendChild(document.createElement("tr"))
				let cell1 = row.appendChild(document.createElement("td"))
				cell1.colSpan = 4
				cell1.classList.add("text-center")
				let newTabButton = cell1.appendChild(document.createElement("button"))
				newTabButton.classList.add("btn", "btn-primary")
				newTabButton.innerText = "New tab"
				newTabButton.addEventListener("click", () => {
					// set the data in the object store to open
					let requestedID = 0
					let allOpen = true
					while (true) {
						// continue until no tab is found
						let tab = currentData.find((tab) => tab.id == requestedID)

						if (tab) {
							requestedID++
							allOpen = allOpen && tab.open == "true"
						} else {
							break
						}
					}
					if (allOpen) {
						// if possible, don't use the tabID parameter
						window.open(".", "_blank")
					} else {
						window.open(".?tabID=" + requestedID, "_blank")
					}
				})

				document.getElementById("storageUsed").innerHTML = sizeString(totalSize)
			}
		})

		document.getElementById("probeRefresh").addEventListener("click", () => {
			// set all open states in indexedDB to false, then send a probe message to all tabs
			let tabsObjectStore = MainController.instance.db.transaction("tabs", "readwrite").objectStore("tabs")
			tabsObjectStore.getAll().onsuccess = function (event) {
				let allTabs: TabState[] = (event.target as IDBRequest).result

				let requests: IDBRequest[] = []
				for (const tab of allTabs) {
					if (tab.id == MainController.instance.tabID) {
						// skip this tab
						continue
					}
					if (tab.open == "true") {
						// set the tab to closed in the db, but keep the data (even if the tab is empty)
						tab.open = "false"
						requests.push(tabsObjectStore.put(tab))
					} else {
						// if the tab is already closed and has no data, delete the entry (keeps the db clean)
						if (tab.data.components.length == 0) {
							requests.push(tabsObjectStore.delete(tab.id))
						}
					}
				}
				Promise.all(
					requests.map(
						(r) =>
							new Promise((res, rej) => {
								r.onsuccess = () => res(true)
								r.onerror = () => rej()
							})
					)
				).then(() => {
					// after all tabs are closed (in the db, not the tab in the browser), send a probe message to all tabs
					// this will cause all open tabs to set their state to open=true again
					settingsModalEl.dispatchEvent(new Event("show.bs.modal"))
					setTimeout(() => {
						MainController.instance.sendBroadcastMessage("probe")
					}, 10)
				})
			}
		})

		const favicon = document.getElementById("favicon") as HTMLLinkElement
		const faviconLink = favicon.href
		const faviconAlternate = document.getElementById("faviconAlternate") as HTMLLinkElement
		const alternateLink = faviconAlternate.href
		faviconAlternate.href = " "
		faviconAlternate.disabled = true

		this.broadcastChannel.onmessage = (event) => {
			const msg = event.data as MessageData

			if (msg.type == "show") {
				const tabID = parseInt(msg.payload) // get the tabID
				if (tabID == MainController.instance.tabID) {
					const oldTitle = document.title

					let darkMode = true
					const switchFavicon = () => {
						if (darkMode) {
							favicon.href = alternateLink
							document.title = "Click here!"
						} else {
							favicon.href = faviconLink
							document.title = oldTitle
						}
						darkMode = !darkMode
					}
					const interval = setInterval(switchFavicon, 1100)
					switchFavicon()

					// Stop flashing if tab becomes visible
					document.addEventListener("visibilitychange", () => {
						if (!document.hidden) {
							clearInterval(interval)
							darkMode = false
							switchFavicon()
						}
					})
				}
			} else if (msg.type == "update") {
				if (settingsModalEl.classList.contains("show")) {
					settingsModalEl.dispatchEvent(new Event("show.bs.modal"))
				}
			} else if (msg.type == "clipboard") {
				CopyPaste.setClipboard(msg.payload)
			} else if (msg.type == "probe") {
				// also respond with the orginal sender as the payload
				this.sendBroadcastMessage("probe-response", msg.from)
			} else if (msg.type == "probe-response") {
				if (msg.payload != this.tabID) {
					// only handle response if the orignal probe message came from this tab
					return
				}

				// set the indexedDB entry with tabID msg.tabID to open=true
				let tabsObjectStore = MainController.instance.db.transaction("tabs", "readwrite").objectStore("tabs")
				tabsObjectStore.get(msg.from).onsuccess = function (event) {
					const data = (event.target as IDBRequest).result as TabState
					if (data) {
						data.open = "true"
						tabsObjectStore.put(data).onsuccess = function () {
							MainController.instance.sendBroadcastMessage("update")
						}
					}
				}
				if (settingsModalEl.classList.contains("show")) {
					settingsModalEl.dispatchEvent(new Event("show.bs.modal"))
				}
			}
			return false
		}

		function sizeString(size: number) {
			if (size < 1024) {
				return size + " B"
			} else if (size < 1024 * 1024) {
				return (size / 1024).toFixed(2) + " KB"
			} else if (size < 1024 * 1024 * 1024) {
				return (size / (1024 * 1024)).toFixed(2) + " MB"
			} else {
				return (size / (1024 * 1024 * 1024)).toFixed(2) + " GB"
			}
		}

		function countComponents(data: ComponentSaveObject[]) {
			let count = 0
			for (const component of data) {
				if (component.type == "group") {
					count += countComponents((component as GroupSaveObject).components)
				}
				count++
			}
			return count
		}
	}

	public sendBroadcastMessage(type: string, payload?: any) {
		const broadcastMessage: MessageData = {
			type: type,
			from: this.tabID,
		}
		if (payload != undefined) {
			broadcastMessage.payload = payload
		}
		this.broadcastChannel.postMessage(broadcastMessage)
	}

	/** Saves the circuit of this browser tab soon, e.g. because the browser could crash. Call it after every change. */
	public scheduleTabSave() {
		// the running timer isn't restarted, so it also saves during many changes in a row
		this.tabSaveTimer ??= window.setTimeout(() => {
			// also if an unload was canceled, e.g. by a download
			this.isTabOpen = true
			this.writeTab()
		}, 500)
	}

	private saveCurrentState(closeTab = true) {
		Undo.addState()
		if (closeTab) {
			this.isTabOpen = false
		}
		this.writeTab()
	}

	/**
	 * Writes the last undo state and the settings of this browser tab into the database. While the page is unloaded, there
	 * is no time to wait for an answer of the database. So this must not read the old entry first, and commits explicitly.
	 */
	private writeTab() {
		window.clearTimeout(this.tabSaveTimer)
		this.tabSaveTimer = undefined
		const { circuit } = currentEditor.history
		if (!this.db || this.tabID < 0 || !circuit) {
			// not loaded yet
			return
		}
		const data = writeCircuit(circuit) as SaveFileFormat

		const transaction = this.db.transaction("tabs", "readwrite")
		transaction.oncomplete = () => this.sendBroadcastMessage("update")
		const tabsObjectStore = transaction.objectStore("tabs")
		if (data.components.length == 0 && !this.isTabOpen) {
			// if no data is present, delete the entry (keeps the db clean)
			tabsObjectStore.delete(this.tabID)
		} else {
			const canvasController = CanvasController.instance
			const tab: TabState = {
				id: this.tabID,
				open: String(this.isTabOpen),
				data,
				settings: {
					gridVisible: canvasController.gridVisible,
					majorGridSizecm: canvasController.majorGridSizecm,
					majorGridSubdivisions: canvasController.majorGridSubdivisions,
					viewBox: canvasController.canvas.viewbox(),
					viewZoom: canvasController.currentZoom,
				},
				designName: this.designName.value || undefined,
			}
			tabsObjectStore.put(tab)
		}
		transaction.commit()
	}

	/**
	 * initialises keyboard shortcuts
	 */
	private initShortcuts() {
		// Behind an open dialog only undo and redo work: "Del" on one of its buttons would delete the selection
		const acceptsShortcuts = hotkeys.filter
		hotkeys.filter = (event) =>
			acceptsShortcuts(event) &&
			(!document.querySelector(".modal.show") ||
				((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())))

		// stop reload behaviour
		hotkeys("ctrl+r,command+r", () => false)

		// rotate selection
		hotkeys("ctrl+r,command+r", () => {
			if (this.mode == Modes.COMPONENT) {
				ComponentPlacer.instance.placeRotate(-90)
			} else {
				if (SelectionController.instance.hasSelection()) {
					SelectionController.instance.rotateSelection(-90)
					Undo.addState()
				}
			}
			return false
		})
		hotkeys("ctrl+shift+r,command+shift+r", () => {
			if (this.mode == Modes.COMPONENT) {
				ComponentPlacer.instance.placeRotate(90)
			} else {
				if (SelectionController.instance.hasSelection()) {
					SelectionController.instance.rotateSelection(90)
					Undo.addState()
				}
			}
			return false
		})

		//flip selection
		hotkeys("shift+x", () => {
			if (this.mode == Modes.COMPONENT) {
				ComponentPlacer.instance.placeFlip(true)
			} else {
				if (SelectionController.instance.hasSelection()) {
					SelectionController.instance.flipSelection(true)
					Undo.addState()
				}
			}
			return false
		})
		hotkeys("shift+y", () => {
			if (this.mode == Modes.COMPONENT) {
				ComponentPlacer.instance.placeFlip(false)
			} else {
				if (SelectionController.instance.hasSelection()) {
					SelectionController.instance.flipSelection(false)
					Undo.addState()
				}
			}
			return false
		})

		// select everything
		hotkeys("ctrl+a,command+a", () => {
			SelectionController.instance.selectAll()
			return false
		})

		//undo/redo
		hotkeys("ctrl+z,command+z", () => {
			Undo.undo()
			return false
		})
		hotkeys("ctrl+y,command+y", () => {
			Undo.redo()
			return false
		})
		document.getElementById("undoButton").addEventListener("click", () => Undo.undo())
		document.getElementById("redoButton").addEventListener("click", () => Undo.redo())

		//copy/paste
		hotkeys("ctrl+c,command+c", () => {
			CopyPaste.copy()
			return false
		})
		hotkeys("ctrl+v,command+v", () => {
			CopyPaste.paste()
			return false
		})
		hotkeys("ctrl+x,command+x", () => {
			CopyPaste.cut()
			return false
		})

		//save/load
		hotkeys("ctrl+s,command+s", () => {
			SaveController.instance.save()
			return false
		})
		hotkeys("ctrl+o,command+o", () => {
			SaveController.instance.load()
			return false
		})
		hotkeys("ctrl+shift+o,command+shift+o", () => {
			ImportController.instance.open("paste")
			return false
		})
		hotkeys("ctrl+e,command+e", () => {
			ExportController.instance.exportCircuiTikZ()
			return false
		})
		hotkeys("ctrl+shift+e,command+shift+e", () => {
			ExportController.instance.exportSVG()
			return false
		})

		// mode change
		hotkeys("q", () => {
			document.getElementById("addComponentButton").dispatchEvent(new MouseEvent("click"))
			return false
		})
		hotkeys("esc", () => {
			this.switchMode(Modes.DRAG_PAN)
			return false
		})
		hotkeys("w", () => {
			this.startPlacing(() => new WireComponent())
			return false
		})
		hotkeys("del, backspace", () => {
			if (!SelectionController.instance.hasSelection()) {
				this.switchMode(Modes.ERASE)
			} else {
				SelectionController.instance.removeSelection()
				Undo.addState()
			}
			return false
		})
		hotkeys("t", () => {
			this.startPlacing(() => new RectangleComponent(true))
			return false
		})

		// handle shortcuts for adding components
		// shortcutDict maps the Shortcut key to the title attribute of the html element where the callback can be found
		var shortcutDict: { shortcut: string; component: string }[] = [
			{ shortcut: "g", component: "Ground" },
			{ shortcut: "alt+g,option+g", component: "Ground (tailless)" },
			{ shortcut: "r", component: "Resistor (american)" },
			{ shortcut: "alt+r,option+r", component: "Resistor (european)" },
			{ shortcut: "c", component: "Capacitor" },
			{ shortcut: "alt+c,option+c", component: "Curved (polarized) capacitor" },
			{ shortcut: "l", component: "Inductor (american)" },
			{ shortcut: "alt+l,option+l", component: "Inductor (cute)" },
			{ shortcut: "d", component: "Empty diode" },
			{ shortcut: "b", component: "NPN" },
			{ shortcut: "alt+b,option+b", component: "PNP" },
			{ shortcut: "n", component: "NMOS" },
			{ shortcut: "alt+n,option+n", component: "PMOS" },
			{ shortcut: "x", component: "Plain style crossing node" },
			{ shortcut: "alt+x,option+x", component: "Jumper-style crossing node" },
			{ shortcut: ".", component: "Connected terminal" },
			{ shortcut: "alt+.,option+.", component: "Unconnected terminal" },
		]
		// when a valid shortcut button is pressed, simulate a click on the corresponding button for the component
		for (const { shortcut, component } of shortcutDict) {
			hotkeys(shortcut, () => {
				this.switchMode(Modes.DRAG_PAN) //switch to standard mode to avoid weird states
				var componentButton = document.querySelector('[title="' + component + '"]')
				var clickEvent = new MouseEvent("mouseup", { view: window, bubbles: true, cancelable: true })
				componentButton?.dispatchEvent(clickEvent)
			})
		}
	}

	/**
	 * Init the canvas controller
	 */
	private async initCanvas() {
		let canvasElement: SVGSVGElement = await waitForElementLoaded("canvas")
		if (canvasElement) this.canvasController = new CanvasController(new SVG.Svg(canvasElement))
	}

	/**
	 * Init the mode change buttons.
	 */
	private initModeButtons() {
		this.modeSwitchButtons.modeDragPan = document.getElementById("modeDragPan")
		this.modeSwitchButtons.modeDrawLine = document.getElementById("modeDrawLine")
		this.modeSwitchButtons.modeEraser = document.getElementById("modeEraser")

		this.modeSwitchButtons.modeDragPan.addEventListener("click", () => this.switchMode(Modes.DRAG_PAN), {
			passive: false,
		})
		this.modeSwitchButtons.modeDrawLine.addEventListener(
			"click",
			() => {
				this.switchMode(Modes.DRAG_PAN)
				this.modeSwitchButtons.modeDrawLine.classList.add("selected")
				ComponentPlacer.instance.placeComponent(new WireComponent())
			},
			{ passive: false }
		)
		this.modeSwitchButtons.modeEraser.addEventListener("click", () => this.switchMode(Modes.ERASE), {
			passive: false,
		})
	}

	private addShapeComponentsToOffcanvas(leftOffcanvasAccordion: HTMLDivElement, leftOffcanvasOC: Offcanvas) {
		// Add shapes accordion area
		let groupName = "Basic"
		const collapseGroupID = "collapseGroup-" + groupName.replace(/[^\d\w\-\_]+/gi, "-")

		const accordionGroup = leftOffcanvasAccordion.appendChild(document.createElement("div"))
		accordionGroup.classList.add("accordion-item")

		const accordionItemHeader = accordionGroup.appendChild(document.createElement("h2"))
		accordionItemHeader.classList.add("accordion-header")

		const accordionItemButton = accordionItemHeader.appendChild(document.createElement("button"))
		accordionItemButton.classList.add("accordion-button")
		accordionItemButton.innerText = groupName
		accordionItemButton.setAttribute("aria-controls", collapseGroupID)
		accordionItemButton.setAttribute("aria-expanded", "true")
		accordionItemButton.setAttribute("data-bs-target", "#" + collapseGroupID)
		accordionItemButton.setAttribute("data-bs-toggle", "collapse")
		accordionItemButton.type = "button"

		const accordionItemCollapse = accordionGroup.appendChild(document.createElement("div"))
		accordionItemCollapse.classList.add("accordion-collapse", "collapse", "show")
		accordionItemCollapse.id = collapseGroupID
		accordionItemCollapse.setAttribute("data-bs-parent", "#leftOffcanvasAccordion")

		const accordionItemBody = accordionItemCollapse.appendChild(document.createElement("div"))
		accordionItemBody.classList.add("accordion-body", "iconLibAccordionBody")

		//Add Short
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "short path")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Short"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()

				this.switchMode(Modes.DRAG_PAN)
				let newComponent = new PathLineComponent("short")
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(-1, -14, 30, 15)
			svgIcon.line(0, -7, 29, -7).stroke({ color: defaultStroke, width: 2 })
		}

		//Add Open
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "open path")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Open"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()

				this.switchMode(Modes.DRAG_PAN)
				let newComponent = new PathLineComponent("open")
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(-1, -14, 30, 15)
			svgIcon.circle(5).fill("none").stroke({ color: defaultStroke, width: 1 }).center(4, -7)
			svgIcon.circle(5).fill("none").stroke({ color: defaultStroke, width: 1 }).center(25, -7)
		}

		//Add Text
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "text node")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Text"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()

				this.switchMode(Modes.DRAG_PAN)
				let newComponent = new RectangleComponent(true)
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(-1, -14, 30, 15)
			svgIcon.text((add) => {
				add.tspan("Text").fill({ color: defaultStroke })
			})
		}

		//Add rectangle
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "rect rectangle node")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Rectangle/Text"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()

				this.switchMode(Modes.DRAG_PAN)
				let newComponent = new RectangleComponent(false)
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(0, 0, 17, 12)
			svgIcon.rect(15, 10).move(1, 1).fill("none").stroke({
				color: defaultStroke,
				width: 1,
			})
		}
		//Add Ellipse
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "ellipse circle node")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Ellipse"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()
				this.switchMode(Modes.COMPONENT)

				if (ComponentPlacer.instance.component) {
					ComponentPlacer.instance.placeCancel()
				}

				let newComponent = new EllipseComponent()
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(0, 0, 17, 12)
			svgIcon.ellipse(15, 10).move(1, 1).fill("none").stroke({
				color: defaultStroke,
				width: 1,
			})
		}

		//Add Polygon
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "polygon path")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Polygon"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()
				this.switchMode(Modes.COMPONENT)

				if (ComponentPlacer.instance.component) {
					ComponentPlacer.instance.placeCancel()
				}

				let newComponent = new PolygonComponent()
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(0, 0, 17, 12)
			svgIcon
				.polygon([
					[1, 1],
					[16, 1],
					[15, 11],
					[11, 9],
					[5, 11],
				])
				.fill("none")
				.stroke({
					color: defaultStroke,
					width: 1,
				})
		}

		//Add straight line
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "straight line path")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Straight line"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()

				this.switchMode(Modes.DRAG_PAN)
				let newComponent = new WireComponent(true)
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(0, 0, 17, 12)
			svgIcon.line(2, 10, 15, 2).stroke({ color: defaultStroke, width: 1, opacity: 1 })
		}

		//Add straight arrow
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "straight arrow path")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Straight arrow"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()

				this.switchMode(Modes.DRAG_PAN)
				let newComponent = new WireComponent(true, true)
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(-1, -1, 12, 6)
			svgIcon
				.polygon([
					[6, 0],
					[10, 2],
					[6, 4],
					[6, 2.2],
					[0, 2.2],
					[0, 1.8],
					[6, 1.8],
				])
				.rotate(-30, 5, 2)
				.fill({ color: defaultStroke })
		}

		//Add arrow
		{
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute("searchData", "arrow path")
			addButton.ariaRoleDescription = "button"
			addButton.title = "Arrow"

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()

				this.switchMode(Modes.DRAG_PAN)
				let newComponent = new WireComponent(false, true)
				ComponentPlacer.instance.placeComponent(newComponent)

				leftOffcanvasOC.hide()
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			let svgIcon = SVG.SVG().addTo(addButton)
			svgIcon.viewbox(-1, -2, 12, 8)
			svgIcon
				.polyline([
					[0, 5],
					[5, 5],
					[5, 0],
					[9.1, 0],
				])
				.stroke({ color: defaultStroke, width: 0.5 })
				.fill("none")
			svgIcon
				.polygon([
					[9, -1],
					[10.5, 0],
					[9, 1],
				])
				.fill({ color: defaultStroke })
		}
	}

	/**
	 * Init the left add offcanvas.
	 */
	private async initAddComponentOffcanvas() {
		const leftOffcanvas: HTMLDivElement = document.getElementById("leftOffcanvas") as HTMLDivElement
		const leftOffcanvasOC = new Offcanvas(leftOffcanvas)
		document.getElementById("componentFilterInput").addEventListener("input", this.filterComponents)
		document.getElementById("filterRegexButton").addEventListener("click", this.filterComponents)

		const searchBar = document.getElementById("componentFilterInput")
		const focusSearch = () => {
			searchBar.focus()
			leftOffcanvas.removeEventListener("shown.bs.offcanvas", focusSearch)
		}
		// The search would keep the focus until the library is gone, and get the shortcuts that are pressed meanwhile. If the
		// library closes while it still opens, "shown" comes after "hide".
		leftOffcanvas.addEventListener("hide.bs.offcanvas", () => {
			leftOffcanvas.removeEventListener("shown.bs.offcanvas", focusSearch)
			searchBar.blur()
		})

		const addComponentButton: HTMLAnchorElement = document.getElementById("addComponentButton") as HTMLAnchorElement
		addComponentButton.addEventListener(
			"click",
			((ev: PointerEvent) => {
				this.switchMode(Modes.DRAG_PAN)
				leftOffcanvasOC.toggle()
				if (leftOffcanvas.classList.contains("showing") && ev.pointerType !== "touch") {
					searchBar.focus()
					leftOffcanvas.addEventListener("shown.bs.offcanvas", focusSearch)
				}
			}).bind(this),
			{ passive: true }
		)
		const leftOffcanvasAccordion: HTMLDivElement = document.getElementById(
			"leftOffcanvasAccordion"
		) as HTMLDivElement

		const groupedSymbols: Map<string, ComponentSymbol[]> = this.symbols.reduce(
			(
				groupedSymbols: Map<string, ComponentSymbol[]>,
				symbol: ComponentSymbol
			): Map<string, ComponentSymbol[]> => {
				const key = symbol.groupName || "Unsorted components"
				let group = groupedSymbols.get(key)
				if (group) group.push(symbol)
				else groupedSymbols.set(key, [symbol])
				return groupedSymbols
			},
			new Map()
		)

		this.addShapeComponentsToOffcanvas(leftOffcanvasAccordion, leftOffcanvasOC)

		for (const [groupName, symbols] of groupedSymbols.entries()) {
			const collapseGroupID = "collapseGroup-" + groupName.replace(/[^\d\w\-\_]+/gi, "-")

			const accordionGroup = leftOffcanvasAccordion.appendChild(document.createElement("div"))
			accordionGroup.classList.add("accordion-item")

			const accordionItemHeader = accordionGroup.appendChild(document.createElement("h2"))
			accordionItemHeader.classList.add("accordion-header")

			const accordionItemButton = accordionItemHeader.appendChild(document.createElement("button"))
			accordionItemButton.classList.add("accordion-button", "collapsed")
			accordionItemButton.innerText = groupName
			accordionItemButton.setAttribute("aria-controls", collapseGroupID)
			accordionItemButton.setAttribute("aria-expanded", "false")
			accordionItemButton.setAttribute("data-bs-target", "#" + collapseGroupID)
			accordionItemButton.setAttribute("data-bs-toggle", "collapse")
			accordionItemButton.type = "button"

			const accordionItemCollapse = accordionGroup.appendChild(document.createElement("div"))
			accordionItemCollapse.classList.add("accordion-collapse", "collapse")
			accordionItemCollapse.id = collapseGroupID
			accordionItemCollapse.setAttribute("data-bs-parent", "#leftOffcanvasAccordion")

			const accordionItemBody = accordionItemCollapse.appendChild(document.createElement("div"))
			accordionItemBody.classList.add("accordion-body", "iconLibAccordionBody")

			const buttons = symbols.flatMap((symbol): [ComponentSymbol, LibraryPreset?][] => [
				[symbol],
				...PRESETS.filter(({ id }) => id === symbol.tikzName).map(
					(preset): [ComponentSymbol, LibraryPreset] => [symbol, preset]
				),
			])
			for (const [symbol, preset] of buttons) {
				const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
				addButton.classList.add("libComponent")
				addButton.setAttribute(
					"searchData",
					// each label once: the search finds letters that are far apart
					[
						...new Set([
							symbol.tikzName,
							symbol.isNodeSymbol ? "node" : "path",
							...[
								...symbol.possibleOptions,
								...symbol.possibleEnumOptions.flatMap((enumOption) => enumOption.options),
							].map((option) => option.displayName ?? option.name),
						]),
					].join(" ")
				)
				addButton.ariaRoleDescription = "button"
				addButton.title = preset?.name ?? (symbol.displayName || symbol.tikzName)

				const listener = (ev: MouseEvent) => {
					ev.preventDefault()
					this.switchMode(Modes.COMPONENT)

					if (ComponentPlacer.instance.component) {
						ComponentPlacer.instance.placeCancel()
					}

					let newComponent: CircuitComponent
					if (symbol.isNodeSymbol) {
						newComponent = new NodeSymbolComponent(symbol, preset?.options)
					} else {
						newComponent = new PathSymbolComponent(symbol)
					}
					ComponentPlacer.instance.placeComponent(newComponent)

					leftOffcanvasOC.hide()
				}

				addButton.addEventListener("mouseup", listener)
				addButton.addEventListener("touchstart", listener, { passive: false })

				const thumbnail =
					preset ?
						createThumbnail(
							symbol,
							presetOptions(
								{ pinLabels: symbol.pinLabels, numbers: symbol.possibleNumbers },
								preset.options
							)
						)
					:	createThumbnail(symbol)
				thumbnail.addTo(addButton)
			}
		}
	}

	/**
	 * filter the components in the left OffCanvas to only show what matches the search string (in a new accordeon item)
	 */
	private filterComponents(evt: Event) {
		evt.preventDefault()
		evt.stopPropagation()

		const element = document.getElementById("componentFilterInput") as HTMLInputElement
		const feedbacktext = document.getElementById("invalid-feedback-text")
		const filterWithRegex = document.getElementById("filterRegexButton").classList.contains("active")

		let text = element.value
		let regex = null
		if (filterWithRegex) {
			regex = new RegExp(text, "i")
			element.classList.remove("is-invalid")
			feedbacktext.classList.add("d-none")
		} else {
			try {
				regex = new RegExp(".*" + text.split("").join(".*") + ".*", "i")
				element.classList.remove("is-invalid")
				feedbacktext.classList.add("d-none")
			} catch (e) {
				text = ""
				regex = new RegExp(text, "i")
				element.classList.add("is-invalid")
				feedbacktext.classList.remove("d-none")
			}
		}

		const accordion = document.getElementById("leftOffcanvasAccordion")

		const accordionItems = accordion.getElementsByClassName("accordion-item")
		Array.prototype.forEach.call(accordionItems, (accordionItem: HTMLDivElement, index: number) => {
			const libComponents = accordionItem.getElementsByClassName("libComponent")
			let showCount = 0
			Array.prototype.forEach.call(libComponents, (libComponent: HTMLDivElement) => {
				if (text) {
					if (!(regex.test(libComponent.title) || regex.test(libComponent.getAttribute("searchData")))) {
						libComponent.classList.add("d-none")
						return
					}
				}
				libComponent.classList.remove("d-none")
				showCount++
			})
			if (showCount === 0) {
				accordionItem.classList.add("d-none")
			} else {
				accordionItem.classList.remove("d-none")
			}

			if (text) {
				accordionItem.children[0]?.children[0]?.classList.remove("collapsed")
				accordionItem.children[1]?.classList.add("show")
			} else {
				accordionItem.children[0]?.children[0]?.classList.add("collapsed")
				accordionItem.children[1]?.classList.remove("show")
			}

			if (index === 0) {
				accordionItem.children[0]?.children[0]?.classList.remove("collapsed")
				accordionItem.children[1]?.classList.add("show")
			}
		})
	}

	/**
	 * Places a new component. What is going on ends before it is created: a new component is in the circuit at once, and
	 * would be in the undo state of an interrupted drag.
	 */
	private startPlacing(create: () => CircuitComponent) {
		this.switchMode(Modes.DRAG_PAN)
		this.switchMode(Modes.COMPONENT)
		ComponentPlacer.instance.placeComponent(create())
	}

	/**
	 * Switches the mode. This deactivates the old controller and activates the new one.
	 */
	public switchMode(newMode: Modes) {
		if (newMode == this.mode) return
		let oldMode = this.mode
		this.mode = newMode

		switch (oldMode) {
			case Modes.DRAG_PAN:
				this.modeSwitchButtons.modeDragPan.classList.remove("selected")
				CanvasController.instance.deactivatePanning()
				SelectionController.instance.deactivateSelection()
				break
			case Modes.ERASE:
				this.modeSwitchButtons.modeEraser.classList.remove("selected")
				EraseController.instance.deactivate()
				break
			case Modes.COMPONENT:
				this.modeSwitchButtons.modeDragPan.classList.remove("selected")
				this.modeSwitchButtons.modeDrawLine.classList.remove("selected")
				ComponentPlacer.instance.placeCancel()
				CanvasController.instance.deactivatePanning()
				break
			default:
				break
		}

		switch (newMode) {
			case Modes.DRAG_PAN:
				this.modeSwitchButtons.modeDragPan.classList.add("selected")
				CanvasController.instance.activatePanning()
				SelectionController.instance.activateSelection()
				break
			case Modes.ERASE:
				this.modeSwitchButtons.modeEraser.classList.add("selected")
				EraseController.instance.activate()
				break
			case Modes.COMPONENT:
				this.modeSwitchButtons.modeDragPan.classList.add("selected")
				CanvasController.instance.activatePanning()
				break
			default:
				break
		}
	}

	public updateTheme() {
		if (this.darkModeLast == this.darkMode) {
			return
		}

		for (const instance of this.circuitComponents) {
			instance.updateTheme()
		}

		this.darkModeLast = this.darkMode
	}

	/** Removes a component from the circuit, or one that is not placed yet from the canvas */
	public removeComponent(component: CircuitComponent) {
		const { document } = currentEditor
		if (document.has(component.data.id)) {
			document.remove(component.data.id)
		} else if (component.visualization.node.isConnected) {
			component.remove()
		}
	}
}
