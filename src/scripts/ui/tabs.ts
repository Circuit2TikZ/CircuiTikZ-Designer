import type { App, CanvasPosition } from "../commands/app"
import { loadCircuit } from "../commands/load"
import type { SavedComponent, SaveFile } from "../save/saveFile"
import { isNewerSaveVersion } from "../save/saveVersion"
import { DEFAULT_SETTINGS, writeCircuit } from "../save/writeCircuit"
import type { ViewSettings, ViewValues } from "../state/viewSettings"

type CanvasSettings = Partial<Omit<ViewValues, "designName"> & CanvasPosition>

type TabState = {
	id: number
	open: string
	data: SaveFile
	settings: CanvasSettings
	designName?: string
}

type MessageData = {
	type: string
	from: number
	payload?: any
}

/** What the dialog shows of a tab */
export interface TabInfo {
	id: number
	name: string
	state: "this" | "open" | "closed"
	/** How many */
	components: number
	/** In bytes, about */
	size: number
}

const finished = <T>(request: IDBRequest<T>) =>
	new Promise<T>((resolve, reject) => {
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})

/** The browser tabs: each one saves its circuit in the database, and they know about each other */
export class Tabs {
	private readonly broadcastChannel = new BroadcastChannel("circuitikz-designer")
	private db: IDBDatabase
	private tabID = -1
	/** Whether the entry of this browser tab in the database is marked as open */
	private isTabOpen = true
	private tabSaveTimer: number
	/** Another tab was opened, closed or changed */
	public onchange = () => {}

	constructor(
		private readonly app: App,
		private readonly view: ViewSettings
	) {
		app.editor.history.subscribe(() => this.scheduleTabSave())
		view.subscribe(() => this.scheduleTabSave())
	}

	/** Shows the circuit of this browser tab, and begins to save it */
	public open() {
		// remove old localStorage data
		localStorage.removeItem("currentProgress")
		localStorage.removeItem("circuit2tikz-designer-grid")
		localStorage.removeItem("circuitikz-designer-grid")
		localStorage.removeItem("circuitikz-designer-saveState")
		sessionStorage.removeItem("circuitikz-designer-tabID")

		const IDBrequest = indexedDB.open("circuitikz-designer-db", 1)
		IDBrequest.onerror = (event) => {
			console.error("IndexedDB error")
			console.error(event)
		}
		IDBrequest.onupgradeneeded = (event) => {
			this.db = (event.target as IDBOpenDBRequest).result
			if (!this.db.objectStoreNames.contains("tabs")) {
				const objectStore = this.db.createObjectStore("tabs", { keyPath: "id" })
				objectStore.createIndex("open", "open", { unique: false })
			}
		}
		IDBrequest.onsuccess = (event) => {
			this.db = (event.target as IDBOpenDBRequest).result

			window.addEventListener("visibilitychange", (ev) => {
				if (document.visibilityState == "hidden") {
					this.saveCurrentState(false)
				}
			})

			window.addEventListener("beforeunload", (ev) => {
				this.saveCurrentState()
			})

			let tabsObjectStore = this.db.transaction("tabs", "readwrite").objectStore("tabs")

			// the URL of the current page
			var url = new URL(window.location.href)
			// check if a tabID is requested in the URL, otherwise use the first closed tab
			var requestedID = parseInt(url.searchParams.get("tabID"))

			tabsObjectStore.getAll().onsuccess = (event) => {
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
					this.tabID = requestedTab.id
					this.view.update({ designName: requestedTab.designName ?? "" })
					this.showSettings(requestedTab.settings)
					loadCircuit(this.app.editor, requestedTab.data)
					tabsObjectStore.put(requestedTab).onsuccess = (event) => {
						this.send("update")
					}
				} else {
					// requested tab not found, so we create a new one
					const newEntry: TabState = {
						id: requestedID,
						open: "true",
						data: writeCircuit({ components: [], settings: DEFAULT_SETTINGS }),
						settings: {},
					}
					this.tabID = requestedID
					// the empty canvas, so that the first change can be undone
					this.app.editor.history.commit()
					tabsObjectStore.add(newEntry).onsuccess = (event) => {
						// as soon as the tab is created and saved in the db, we can notify the other tabs
						this.send("update")
					}
				}
			}
		}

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
				if (tabID == this.tabID) {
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
				this.onchange()
			} else if (msg.type == "clipboard") {
				this.app.clipboard.receive(msg.payload)
			} else if (msg.type == "probe") {
				// also respond with the orginal sender as the payload
				this.send("probe-response", msg.from)
			} else if (msg.type == "probe-response") {
				if (msg.payload != this.tabID) {
					// only handle response if the orignal probe message came from this tab
					return
				}

				// set the indexedDB entry with tabID msg.tabID to open=true
				let tabsObjectStore = this.db.transaction("tabs", "readwrite").objectStore("tabs")
				tabsObjectStore.get(msg.from).onsuccess = (event) => {
					const data = (event.target as IDBRequest).result as TabState
					if (data) {
						data.open = "true"
						tabsObjectStore.put(data).onsuccess = () => {
							this.onchange()
							this.send("update")
						}
					}
				}
			}
			return false
		}
	}

	/** All circuits in the database, also the ones of closed tabs. The one of this tab as it was saved last. */
	public async list(): Promise<TabInfo[]> {
		const tabs = await this.readAll()
		return tabs.map(({ id, open, data, designName }) => ({
			id,
			name: designName || `Tab ${id + 1}`,
			state:
				id === this.tabID ? "this"
				: open === "true" ? "open"
				: "closed",
			components: countComponents(data.components),
			size: memorySizeOf(data),
		}))
	}

	/** Opens the circuit of a closed tab in a new one, or an empty one without an ID */
	public async openTab(id?: number) {
		const tabs = await this.readAll()
		const byId = new Map(tabs.map((tab) => [tab.id, tab]))
		let opened = id ?? 0
		if (id === undefined) while (byId.has(opened)) opened++
		// without an ID in its URL, a tab takes the first circuit that isn't open
		const isFirst = Array.from({ length: opened }, (_, i) => byId.get(i)).every((tab) => tab?.open === "true")
		window.open(isFirst ? "." : `.?tabID=${opened}`, "_blank")
	}

	/** Another tab can't be brought to the front, so it blinks */
	public highlight(id: number) {
		this.send("show", id)
	}

	public async remove(id: number) {
		await finished(this.store("readwrite").delete(id))
		this.send("update")
	}

	/** Finds the tabs that are really open: one that crashed is still marked. Also deletes empty circuits. */
	public async checkOpen() {
		const store = this.store("readwrite")
		const others = (await finished<TabState[]>(store.getAll())).filter(({ id }) => id !== this.tabID)
		await Promise.all(
			others.map((tab) => {
				if (tab.open === "true") return finished(store.put({ ...tab, open: "false" }))
				if (tab.data.components.length === 0) return finished(store.delete(tab.id))
			})
		)
		// the open ones answer and are marked again
		this.send("probe")
	}

	private store(mode: IDBTransactionMode = "readonly") {
		return this.db.transaction("tabs", mode).objectStore("tabs")
	}
	private readAll = () => finished<TabState[]>(this.store().getAll())

	private showSettings(settings: CanvasSettings) {
		const { values } = this.view
		this.view.update({
			gridVisible: settings.gridVisible ?? values.gridVisible,
			majorGridSizecm: settings.majorGridSizecm || values.majorGridSizecm,
			majorGridSubdivisions: settings.majorGridSubdivisions || values.majorGridSubdivisions,
		})
		if (settings.viewBox) {
			this.app.canvas.position = { viewBox: settings.viewBox, viewZoom: settings.viewZoom }
		}
	}

	/** Sends a message to the other browser tabs */
	public send(type: string, payload?: any) {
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
	private scheduleTabSave() {
		// the running timer isn't restarted, so it also saves during many changes in a row
		this.tabSaveTimer ??= window.setTimeout(() => {
			// also if an unload was canceled, e.g. by a download
			this.isTabOpen = true
			this.writeTab()
		}, 500)
	}

	public saveCurrentState(closeTab = true) {
		this.app.editor.history.commit()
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
		const { circuit } = this.app.editor.history
		if (!this.db || this.tabID < 0 || !circuit) {
			// not loaded yet
			return
		}
		const data = writeCircuit(circuit)

		const transaction = this.db.transaction("tabs", "readwrite")
		transaction.oncomplete = () => this.send("update")
		const tabsObjectStore = transaction.objectStore("tabs")
		if (data.components.length == 0 && !this.isTabOpen) {
			// if no data is present, delete the entry (keeps the db clean)
			tabsObjectStore.delete(this.tabID)
		} else {
			const { designName, ...grid } = this.view.values
			const tab: TabState = {
				id: this.tabID,
				open: String(this.isTabOpen),
				data,
				settings: { ...grid, ...this.app.canvas.position },
				designName: designName || undefined,
			}
			tabsObjectStore.put(tab)
		}
		transaction.commit()
	}
}

function countComponents(data: SavedComponent[]) {
	let count = 0
	for (const component of data) {
		if (component.type == "group") {
			count += countComponents((component as SavedComponent & { components: SavedComponent[] }).components)
		}
		count++
	}
	return count
}

function memorySizeOf(obj) {
	var bytes = 0

	function sizeOf(obj) {
		if (obj !== null && obj !== undefined) {
			switch (typeof obj) {
				case "number":
					bytes += 8
					break
				case "string":
					bytes += obj.length * 2
					break
				case "boolean":
					bytes += 4
					break
				case "object":
					var objClass = Object.prototype.toString.call(obj).slice(8, -1)
					if (objClass === "Object" || objClass === "Array") {
						for (var key in obj) {
							if (!obj.hasOwnProperty(key)) continue
							sizeOf(obj[key])
						}
					} else bytes += obj.toString().length * 2
					break
			}
		}
		return bytes
	}
	return sizeOf(obj)
}
