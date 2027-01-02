import hotkeys from "hotkeys-js"
import type { App } from "../commands/app.ts"
import { commands, runCommand } from "../commands/commands.ts"
import { exportTikzSnippet } from "../export/tikz.ts"
import type { ImportResult } from "../import/diagnostics.ts"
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

/**
 * Copies, cuts and pastes with the clipboard of the system. The events of the browser need no permission, unlike a button
 * to paste: that is why there is none.
 *
 * @param report is called if there is something to say about pasted code
 */
export function listenToClipboard(app: App, report: (result: ImportResult) => void) {
	// Text fields and dialogs keep their own copy and paste. What has the focus decides, not the target of the event: in
	// Firefox, that is where the text cursor was last, e.g. in a dialog that is closed.
	const isForCanvas = () => hotkeys.filter({ target: document.activeElement } as unknown as KeyboardEvent)

	for (const type of ["copy", "cut"] as const) {
		document.addEventListener(type, (event) => {
			if (!isForCanvas()) return
			const { document: circuit, selection, measure } = app.editor
			const components = selection.ids.map((id) => circuit.get(id))
			const { settings } = circuit
			if (!runCommand(app, commands[type])) return
			const code = exportTikzSnippet({ components, settings }, measure)
			event.clipboardData.setData("text/plain", code)
			event.clipboardData.setData("text/html", toHtml(code, app.clipboard.json))
			event.preventDefault()
		})
	}

	const paste = (data: DataTransfer) => {
		const json = fromHtml(data.getData("text/html"))
		if (json !== null) {
			const problem = app.clipboard.receive(json)
			if (problem) app.page.warn(`The copied components can't be pasted. ${problem}`)
			else runCommand(app, commands.paste)
			return
		}
		const text = data.getData("text/plain")
		const format = detectFormat(text)
		if (!format) {
			app.page.warn("There are no components and no CircuiTikZ code in the clipboard.")
			return
		}
		const result = importText(app, text, format, { isPasted: true })
		if (result.diagnostics.length > 0 || result.components.length === 0) report(result)
	}
	document.addEventListener("paste", (event) => {
		if (!isForCanvas()) return
		event.preventDefault()
		try {
			paste(event.clipboardData)
		} catch (error) {
			// any program can write to the clipboard, e.g. values that are far too large to draw
			console.error("Pasting failed", error)
			app.page.warn(
				"This can't be pasted: something in it can't be read or drawn. The circuit is as it was before."
			)
		}
	})
}
