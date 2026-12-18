import { Modal, Tooltip } from "bootstrap"
import {
	SelectionController,
	MainController,
	defaultStroke,
	defaultFill,
	TextProperty,
	EnvironmentVariableController,
	getBaseFontSize,
	resolveDrawingColors,
	resolveSymbolColors,
} from "../internal"
import FileSaver from "file-saver"
import * as prettier from "prettier"
import * as SVG from "@svgdotjs/svg.js"
const parserXML = require("@prettier/plugin-xml").default

type SVGExportMode = "light" | "dark"

/** colors which replace the theme dependent CSS variables in the exported SVG */
const svgExportColors: Record<SVGExportMode, { stroke: string; fill: string }> = {
	light: { stroke: "#000", fill: "#ffffff" },
	dark: { stroke: "#fff", fill: "#000000" },
}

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
	private svgBackgroundColors: Record<SVGExportMode, string> = {
		light: svgExportColors.light.fill,
		dark: svgExportColors.dark.fill,
	}
	/** the SVG markup of the current export, still containing the theme dependent CSS variables */
	private svgTemplate = ""
	private svgViewBox: SVG.Box
	/** formatting is asynchronous, this is used to discard outdated results */
	private svgRenderID = 0

	private defaultDisplay: string

	private usedIDs: Map<string, number>
	public createExportID(prefix = "N"): string {
		let currentID: number
		if (this.usedIDs.has(prefix)) {
			currentID = this.usedIDs.get(prefix)
			currentID++
		} else {
			currentID = 1
		}
		while (this.isIDUsed(prefix + currentID)) currentID++
		this.usedIDs.set(prefix, currentID)
		return prefix + currentID
	}

	private isIDUsed(id: string): boolean {
		for (const component of MainController.instance.circuitComponents) {
			// check if another component with the same name already exists
			if ("name" in component) {
				let name = component.name as TextProperty
				if (name.value == id) {
					return true
				}
			}
		}
		return false
	}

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

		this.usedIDs = new Map<string, number>()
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
	 * Shows the exportModal with the CitcuiTikZ code.
	 */
	exportCircuiTikZ() {
		this.heading.innerHTML = "Export CircuiTi<i>k</i>Z code"
		this.showSVGOptions(false)
		this.exportedContent.parentElement.style.display = this.defaultDisplay
		// create extension select list
		const extensions = [".tikz", ".tex", ".pgf"]

		// actually export/create the string
		{
			let circuitElements = []
			let requiredTikzLibraries: Set<string> = new Set<string>()
			for (const circuitElement of MainController.instance.circuitComponents) {
				circuitElement.requiredTikzLibraries().forEach((item) => requiredTikzLibraries.add(item))
				circuitElements.push("\t" + circuitElement.toTikzString())
			}
			let libraryStr =
				requiredTikzLibraries.size > 0 ?
					"\\usetikzlibrary{" + requiredTikzLibraries.values().toArray().join(", ") + "}"
				:	""

			const tikzSettings = EnvironmentVariableController.instance.getTikzSettings()
			let arr = [
				"\\begin{tikzpicture}" + "[" + ["transform shape"].concat(tikzSettings.environment).join(", ") + "]",
				...tikzSettings.ctikzset.map((setting) => "\t\\ctikzset{" + setting + "}"),
				"\t% Paths, nodes and wires:",
				...circuitElements,
				"\\end{tikzpicture}",
			]
			if (libraryStr) {
				arr = [libraryStr].concat(arr)
			}
			// \tiny .. \Huge below resolve against the including document's base font size, so if this diagram
			// wasn't designed for the LaTeX default (10pt), note which base size it actually needs
			const baseFontSize = getBaseFontSize()
			if (baseFontSize !== 10) {
				arr = [
					`% This diagram was designed for a ${baseFontSize}pt base document font size.`,
					`% Text sizes (including \\tiny .. \\Huge below) will only match the design if this code is included in a document using \\documentclass[${baseFontSize}pt]{...} (or an equivalent \\normalsize).`,
				].concat(arr)
			}
			this.exportedContent.rows = arr.length
			this.exportedContent.value = arr.join("\n")
		}
		this.usedIDs.clear()
		this.export(extensions)
	}

	/**
	 * Shows the exportModal with the SVG code.
	 */
	exportSVG() {
		this.heading.textContent = "Export SVG"
		this.showSVGOptions(true)
		this.exportedContent.parentElement.style.display = this.defaultDisplay
		// prepare selection and bounding box
		SelectionController.instance.selectAll()
		SelectionController.instance.deactivateSelection()

		let colorTheme = MainController.instance.darkMode
		MainController.instance.darkMode = false
		MainController.instance.updateTheme()

		//Get the canvas
		let svgObj = new SVG.Svg()
		svgObj.node.style.fontSize = "10pt"
		svgObj.node.style.overflow = "visible"
		// the labels (MathJax) inherit "currentColor", which has to follow the export mode instead of defaulting to black
		svgObj.node.style.color = defaultStroke

		// get all used node/symbol names
		let defsMap: Map<string, SVG.Element> = new Map<string, SVG.Element>()
		let components: SVG.Element[] = []
		for (const instance of MainController.instance.circuitComponents) {
			components.push(instance.toSVG(defsMap))
		}
		resolveSymbolColors(components, defsMap)
		resolveDrawingColors(components)

		// add to defs
		if (defsMap.size > 0) {
			const defs = new SVG.Defs()
			for (const element of defsMap) {
				defs.add(element[1])
			}
			svgObj.add(defs)
		}

		for (const component of components) {
			svgObj.add(component)
		}

		//basic cleanup of invisible components (fill and stroke both need to be invisible)
		for (const removeElement of svgObj.find(
			':is([fill-opacity="0"],[fill="none"],[fill="transparent"]):is([stroke-opacity="0"],[stroke="none"],[stroke-width="0"],[stroke="transparent"])'
		)) {
			removeElement.remove()
		}
		//basic draggable class
		for (const removeClass of svgObj.find(".draggable")) {
			removeClass.removeClass("draggable")
		}

		// bounding box to include all elements. Measured in the document: svg.js measures a detached element as a clone
		// with new ids, in which the <use> elements wouldn't find the copies of the symbols (see resolveSymbolColors)
		const measureContainer = document.createElement("div")
		measureContainer.style.cssText = "position: absolute; left: -100%; top: -100%; opacity: 0; overflow: hidden"
		measureContainer.appendChild(svgObj.node)
		document.body.appendChild(measureContainer)
		let bbox = svgObj.bbox()
		measureContainer.remove()
		if (bbox) {
			//make bbox 2px larger in every direction to not cut of tiny bits of some objects
			bbox.x -= 2
			bbox.y -= 2
			bbox.width += 4
			bbox.height += 4
			svgObj.viewbox(bbox)
		}

		this.svgViewBox = bbox

		// the colors are only filled in by renderSVG, so changing the export options doesn't require a rebuild
		let tempDiv = document.createElement("div")
		tempDiv.appendChild(svgObj.node)
		this.svgTemplate = tempDiv.innerHTML.replaceAll("<br>", "<br/>")

		MainController.instance.darkMode = colorTheme
		MainController.instance.updateTheme()

		this.renderSVG().then(() => {
			this.export([".svg", ".txt"])
			SelectionController.instance.activateSelection()
		})
	}

	private get svgMode(): SVGExportMode {
		return this.svgModeInputs.find((input) => input.checked).value as SVGExportMode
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
		// defaultFill marks areas which look like the background (e.g. the center of ocirc). It is also applied
		// without a solid background, to match whatever the transparent SVG is going to be placed on
		const fill = this.svgBackgroundColors[this.svgMode]

		let markup = this.svgTemplate
			.replaceAll(defaultStroke, svgExportColors[this.svgMode].stroke)
			.replaceAll(defaultFill, fill)
		// many programs don't support CSS variables, see resolveSymbolColors
		if (markup.includes("var(")) {
			console.warn("The SVG export still contains CSS variables")
		}
		if (this.svgBackgroundSwitch.checked) {
			const { x, y, width, height } = this.svgViewBox
			const background = `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"></rect>`
			// insert as the first child of the root element, so it is drawn behind everything else
			markup = markup.replace(/^<svg[^>]*>/, (rootTag) => rootTag + background)
		}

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
