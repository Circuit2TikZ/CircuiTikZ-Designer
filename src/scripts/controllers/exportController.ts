import { Modal, Tooltip } from "bootstrap"
import { componentViews, MainController } from "../internal"
import { createSvgTemplate, svgColors, type SvgMode, type SvgTemplate, withColors } from "../export/svg"
import FileSaver from "file-saver"
import parserXML from "@prettier/plugin-xml"
import * as prettier from "prettier"

/**
 * Parses a hex color code ("#rgb" or "#rrggbb", the "#" is optional)
 * @returns the color in the form "#rrggbb" or null if the input is invalid
 */
function parseHexColor(input: string): string | null {
	const digits = input
		.trim()
		.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1]
		.toLowerCase()
	if (!digits) {
		return null
	}
	return "#" + (digits.length == 3 ? digits.replace(/./g, "$&$&") : digits)
}

/**
 * Contains export functions and controls the "exportModal" (~dialog).
 * @class
 */
export class ExportController {
	private static _instance: ExportController
	public static get instance(): ExportController {
		if (!ExportController._instance) {
			ExportController._instance = new ExportController()
		}
		return ExportController._instance
	}

	private modalElement: HTMLDivElement
	private modal: Modal
	private heading: HTMLHeadingElement
	private exportedContent: HTMLTextAreaElement
	private fileBasename: HTMLInputElement
	private fileExtension: HTMLInputElement
	private fileExtensionDropdown: HTMLUListElement
	private copyButton: HTMLDivElement
	private saveButton: HTMLButtonElement

	private copyTooltip: Tooltip

	private svgOptions: HTMLDivElement
	private svgModeInputs: HTMLInputElement[]
	private svgBackgroundSwitch: HTMLInputElement
	private svgBackgroundColor: HTMLInputElement
	private svgBackgroundHex: HTMLInputElement
	/** the background color is remembered per mode, so switching modes never carries a light color into dark mode */
	private svgBackgroundColors: Record<SvgMode, string> = {
		light: svgColors.light.fill,
		dark: svgColors.dark.fill,
	}
	/** of the current export, so that changing the colors doesn't need a new one */
	private svgTemplate: SvgTemplate
	/** formatting is asynchronous, this is used to discard outdated results */
	private svgRenderID = 0

	private defaultDisplay: string

	/**
	 * Init the ExportController
	 */
	private constructor() {
		this.modalElement = document.getElementById("exportModal") as HTMLDivElement
		this.modal = new Modal(this.modalElement)
		this.heading = document.getElementById("exportModalLabel") as HTMLHeadingElement
		this.exportedContent = document.getElementById("exportedContent") as HTMLTextAreaElement
		this.fileBasename = document.getElementById("exportModalFileBasename") as HTMLInputElement
		this.fileExtension = document.getElementById("exportModalFileExtension") as HTMLInputElement
		this.fileExtensionDropdown = document.getElementById("exportModalFileExtensionDropdown") as HTMLUListElement
		this.copyButton = document.getElementById("copyExportedContent") as HTMLDivElement
		this.saveButton = document.getElementById("exportModalSave") as HTMLButtonElement

		this.defaultDisplay = this.exportedContent.parentElement.style.display

		this.svgOptions = document.getElementById("exportSVGOptions") as HTMLDivElement
		this.svgModeInputs = Array.from(this.svgOptions.querySelectorAll('input[name="exportSVGMode"]'))
		this.svgBackgroundSwitch = document.getElementById("exportSVGBackgroundSwitch") as HTMLInputElement
		this.svgBackgroundColor = document.getElementById("exportSVGBackgroundColor") as HTMLInputElement
		this.svgBackgroundHex = document.getElementById("exportSVGBackgroundHex") as HTMLInputElement

		for (const modeInput of this.svgModeInputs) {
			modeInput.addEventListener("change", () => {
				this.setSVGBackgroundColor(this.svgBackgroundColors[this.svgMode])
			})
		}
		this.svgBackgroundSwitch.addEventListener("change", () => this.renderSVG())
		this.svgBackgroundColor.addEventListener("input", () => {
			this.setSVGBackgroundColor(this.svgBackgroundColor.value)
		})
		// while typing only complete 6 digit codes are applied, otherwise "#123456" would already be expanded at "#123"
		this.svgBackgroundHex.addEventListener("input", () => {
			const color = parseHexColor(this.svgBackgroundHex.value)
			if (color && this.svgBackgroundHex.value.replace("#", "").trim().length == 6) {
				this.setSVGBackgroundColor(color, false)
			}
		})
		// on enter/focus loss the short form is accepted too and invalid input is reset to the current color
		this.svgBackgroundHex.addEventListener("change", () => {
			this.setSVGBackgroundColor(
				parseHexColor(this.svgBackgroundHex.value) ?? this.svgBackgroundColors[this.svgMode]
			)
		})

		let copyButtonDefaultTooltipText = "Copy to clipboard!"
		this.copyButton.addEventListener("hidden.bs.tooltip", (evt) => {
			this.copyButton.setAttribute("data-bs-title", copyButtonDefaultTooltipText)
			this.copyTooltip.dispose()
			this.copyTooltip = new Tooltip(this.copyButton)
		})
		this.copyButton.setAttribute("data-bs-toggle", "tooltip")
		this.copyButton.setAttribute("data-bs-title", copyButtonDefaultTooltipText)
		this.copyTooltip = new Tooltip(this.copyButton)
	}

	exportJSON(text: string) {
		this.heading.textContent = "Save JSON"
		this.showSVGOptions(false)

		// create extension select list
		const extensions = [".json", ".txt"]

		this.exportedContent.rows = Math.max(text.split("\n").length, 2)
		this.exportedContent.value = text

		this.export(extensions)
	}

	/**
	 * Shows the exportModal with the CircuiTikZ code.
	 */
	exportCircuiTikZ(code: string) {
		this.heading.innerHTML = "Export CircuiTi<i>k</i>Z code"
		this.showSVGOptions(false)
		this.exportedContent.parentElement.style.display = this.defaultDisplay
		this.exportedContent.value = code
		this.exportedContent.rows = code.split("\n").length
		this.export([".tikz", ".tex", ".pgf"])
	}

	/**
	 * Shows the exportModal with the SVG code. Nothing may be selected.
	 */
	exportSVG() {
		this.heading.textContent = "Export SVG"
		this.showSVGOptions(true)
		this.exportedContent.parentElement.style.display = this.defaultDisplay

		const { instance } = MainController
		const { darkMode } = instance
		instance.darkMode = false
		instance.updateTheme()
		this.svgTemplate = createSvgTemplate(componentViews.all)
		instance.darkMode = darkMode
		instance.updateTheme()

		this.renderSVG().then(() => this.export([".svg", ".txt"]))
	}

	private get svgMode(): SvgMode {
		return this.svgModeInputs.find((input) => input.checked).value as SvgMode
	}

	/**
	 * Sets the background color of the current export mode and synchronizes both color inputs
	 * @param color the color in the form "#rrggbb"
	 * @param updateHexInput false while the user is typing, so their input isn't overwritten
	 */
	private setSVGBackgroundColor(color: string, updateHexInput = true) {
		this.svgBackgroundColors[this.svgMode] = color
		this.svgBackgroundColor.value = color
		if (updateHexInput) {
			this.svgBackgroundHex.value = color
		}
		this.renderSVG()
	}

	private showSVGOptions(show: boolean) {
		this.svgOptions.classList.toggle("d-none", !show)
		this.svgOptions.classList.toggle("d-flex", show)
	}

	/**
	 * Applies the selected export options to the SVG template and writes the result into the export textarea
	 */
	private async renderSVG() {
		const renderID = ++this.svgRenderID
		const color = this.svgBackgroundColors[this.svgMode]
		const markup = withColors(this.svgTemplate, this.svgMode, color, this.svgBackgroundSwitch.checked)
		const textContent = await prettier.format(markup, {
			parser: "xml",
			plugins: [parserXML],
			tabWidth: 4,
			singleAttributePerLine: true,
			xmlWhitespaceSensitivity: "preserve",
		})
		if (renderID === this.svgRenderID) {
			this.exportedContent.rows = textContent.split("\n").length
			this.exportedContent.value = textContent
		}
	}

	private export(extensions: string[]) {
		// copy text and adjust tooltip for feedback
		const copyText = () => {
			navigator.clipboard.writeText(this.exportedContent.value).then(() => {
				this.copyButton.setAttribute("data-bs-title", "Copied!")
				this.copyTooltip.dispose()
				this.copyTooltip = new Tooltip(this.copyButton)
				this.copyTooltip.show()
			})
		}
		// create listeners
		const saveFile = (() => {
			const filename =
				(this.fileBasename.value.trim() || MainController.instance.designName.value).replace(
					/[^a-z0-9]/gi,
					"_"
				) || "Circuit"
			FileSaver.saveAs(
				new Blob([this.exportedContent.value], { type: "text/x-tex;charset=utf-8" }),
				filename + this.fileExtension.value
			)
		}).bind(this)
		const hideListener = (() => {
			this.exportedContent.value = "" // free memory
			this.copyButton.removeEventListener("click", copyText)
			this.saveButton.removeEventListener("click", saveFile)
			this.fileExtensionDropdown.replaceChildren()
			// "once" is not always supported:
			this.modalElement.removeEventListener("hidden.bs.modal", hideListener)
		}).bind(this)

		this.modalElement.addEventListener("hidden.bs.modal", hideListener, {
			passive: true,
			once: true,
		})

		// create extension select list
		this.fileExtension.value = extensions[0]
		this.fileExtensionDropdown.replaceChildren(
			...extensions.map((ext) => {
				const link = document.createElement("a")
				link.textContent = ext
				link.classList.add("dropdown-item")
				link.addEventListener("click", () => (this.fileExtension.value = ext), {
					passive: true,
				})
				const listElement = document.createElement("li")
				listElement.appendChild(link)
				return listElement
			})
		)

		// add listeners & show modal
		this.copyButton.addEventListener("click", copyText, { passive: true })
		this.saveButton.addEventListener("click", saveFile, { passive: true })

		this.modal.show()
	}
}
