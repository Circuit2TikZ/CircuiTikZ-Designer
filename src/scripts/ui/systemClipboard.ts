import hotkeys from "hotkeys-js"
import type { App } from "../commands/app.ts"
import { commands, runCommand } from "../commands/commands.ts"
import { removeComponents } from "../commands/group.ts"
import { exportTikzSnippet } from "../export/tikz.ts"
import type { ImportResult } from "../import/diagnostics.ts"
import type { ComponentId } from "../model/component.ts"
import { shortcutText } from "./components/shortcutText.ts"
import { detectFormat, importText } from "./dialogs/importText.ts"

/**
 * Copied components are two things in the clipboard of the system: CircuiTikZ code as the text, for a picture in a LaTeX editor, and
 * HTML that shows the same code and has the components in this attribute, for this app. Browsers keep the attribute, but
 * a format of our own doesn't get from one browser to another.
 */
const ATTRIBUTE = "data-circuitikz-designer"

/** Base64, because JSON in an attribute would need escaping */
const encode = (text: string) =>
	btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""))
const decode = (base64: string) => new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)))

function toHtml(code: string, json: string): string {
	const element = document.createElement("pre")
	element.setAttribute(ATTRIBUTE, encode(json))
	element.textContent = code
	return element.outerHTML
}

/** The components in copied HTML as JSON, null if there are none. Nothing in the HTML is run or loaded. */
function fromHtml(html: string): string | null {
	const element = new DOMParser().parseFromString(html, "text/html").querySelector(`[${ATTRIBUTE}]`)
	try {
		return element && decode(element.getAttribute(ATTRIBUTE))
	} catch {
		return null
	}
}

/** Copies, cuts and pastes with the clipboard of the system */
export class SystemClipboard {
	/** @param report is called if there is something to say about pasted code */
	constructor(
		private readonly app: App,
		private readonly report: (result: ImportResult) => void
	) {}

	/** For the shortcuts and the menu of the browser. Its events need no permission. */
	public listen() {
		// Text fields and dialogs keep their own copy and paste. What has the focus decides, not the target of the event: in
		// Firefox, that is where the text cursor was last, e.g. in a dialog that is closed.
		const isForCanvas = () => hotkeys.filter({ target: document.activeElement } as unknown as KeyboardEvent)

		for (const type of ["copy", "cut"] as const) {
			document.addEventListener(type, (event) => {
				const copied = isForCanvas() && this.take()
				if (!copied) return
				for (const [format, text] of Object.entries(copied.data)) event.clipboardData.setData(format, text)
				event.preventDefault()
				if (type === "cut") this.remove(copied.ids)
			})
		}
		document.addEventListener("paste", (event) => {
			if (!isForCanvas()) return
			event.preventDefault()
			this.insert(event.clipboardData.getData("text/html"), event.clipboardData.getData("text/plain"))
		})
	}

	/** For a button */
	public copy = () => this.write(false)
	/** For a button. Nothing is removed if it can't be copied. */
	public cut = () => this.write(true)

	private async write(isCut: boolean) {
		const copied = this.take()
		if (!copied) return
		try {
			const blobs = Object.entries(copied.data).map(([type, text]) => [type, new Blob([text], { type })])
			await navigator.clipboard.write([new ClipboardItem(Object.fromEntries(blobs))])
		} catch {
			this.app.page.warn(
				`The browser didn't allow the app to copy. ${shortcutText(isCut ? "mod+x" : "mod+c")} can still work.`
			)
			return
		}
		if (isCut) this.remove(copied.ids)
	}

	/** For a button. Chrome asks for a permission once, Firefox and Safari show a button to confirm it. */
	public paste = async () => {
		let html: string, text: string
		try {
			const items = await navigator.clipboard.read()
			const read = async (type: string) => {
				const item = items.find(({ types }) => types.includes(type))
				return item ? (await item.getType(type)).text() : ""
			}
			html = await read("text/html")
			text = await read("text/plain")
		} catch {
			this.app.page.warn(
				`The browser didn't allow the app to read the clipboard. ${shortcutText("mod+v")} works without a permission.`
			)
			return
		}
		this.insert(html, text)
	}

	/** Copies what is selected. @returns what belongs into the clipboard, null if nothing can be copied now */
	private take(): { ids: readonly ComponentId[]; data: Record<string, string> } | null {
		const { app } = this
		if (!runCommand(app, commands.copy)) return null
		const { document: circuit, selection, measure } = app.editor
		const { ids } = selection
		const components = ids.map((id) => circuit.get(id))
		const code = exportTikzSnippet({ components, settings: circuit.settings }, measure)
		return { ids, data: { "text/plain": code, "text/html": toHtml(code, app.clipboard.json) } }
	}

	private remove(ids: readonly ComponentId[]) {
		const { editor } = this.app
		editor.step(() =>
			removeComponents(
				editor,
				ids.filter((id) => editor.document.has(id))
			)
		)
	}

	private insert(html: string, text: string) {
		try {
			this.tryToInsert(html, text)
		} catch (error) {
			// any program can write to the clipboard, e.g. values that are far too large to draw
			console.error("Pasting failed", error)
			this.app.page.warn(
				"This can't be pasted: something in it can't be read or drawn. The circuit is as it was before."
			)
		}
	}

	private tryToInsert(html: string, text: string) {
		const { app } = this
		const json = fromHtml(html)
		if (json !== null) {
			const problem = app.clipboard.receive(json)
			if (problem) app.page.warn(`The copied components can't be pasted. ${problem}`)
			else runCommand(app, commands.paste)
			return
		}
		const format = detectFormat(text)
		if (!format) {
			app.page.warn("There are no components and no CircuiTikZ code in the clipboard.")
			return
		}
		const result = importText(app, text, format, { isPasted: true })
		if (result.diagnostics.length > 0 || result.components.length === 0) this.report(result)
	}
}
