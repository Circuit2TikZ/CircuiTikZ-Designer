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

/** The browser tabs: each one saves its circuit in the database, and they know about each other */
export class Tabs {
	private readonly broadcastChannel = new BroadcastChannel("circuitikz-designer")
	private db: IDBDatabase
	private tabID = -1
	/** Whether the entry of this browser tab in the database is marked as open */
	private isTabOpen = true
	private tabSaveTimer: number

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

		//settings modal
		const settingsModalEl = document.getElementById("tabManagementModal") as HTMLDivElement
		const settingsTableBody = document.getElementById("tabManagementTableBody") as HTMLTableSectionElement

		settingsModalEl.addEventListener("show.bs.modal", (event) => {
			this.saveCurrentState(false)
			let tabsObjectStoreRead = this.db.transaction("tabs").objectStore("tabs")

			tabsObjectStoreRead.getAll().onsuccess = (event) => {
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
							let tabsObjectStore = this.db.transaction("tabs", "readwrite").objectStore("tabs")
							tabsObjectStore.delete(tabData.id).onsuccess = () => {
								settingsModalEl.dispatchEvent(new Event("show.bs.modal"))
								this.send("update")
							}
						})
					} else {
						if (tabData.id == this.tabID) {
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
								this.send("show", tabData.id)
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
			let tabsObjectStore = this.db.transaction("tabs", "readwrite").objectStore("tabs")
			tabsObjectStore.getAll().onsuccess = (event) => {
				let allTabs: TabState[] = (event.target as IDBRequest).result

				let requests: IDBRequest[] = []
				for (const tab of allTabs) {
					if (tab.id == this.tabID) {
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
						this.send("probe")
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
				if (settingsModalEl.classList.contains("show")) {
					settingsModalEl.dispatchEvent(new Event("show.bs.modal"))
				}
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
							this.send("update")
						}
					}
				}
				if (settingsModalEl.classList.contains("show")) {
					settingsModalEl.dispatchEvent(new Event("show.bs.modal"))
				}
			}
			return false
		}
	}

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

	private saveCurrentState(closeTab = true) {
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
