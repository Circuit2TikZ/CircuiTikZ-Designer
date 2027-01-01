import { Modal } from "bootstrap"
import { type OptionValue, parseOption } from "../../save/legacyOptions"
import { DEFAULTS } from "../../../generated/ctikz/components"
import { ANNOTATION_SETTINGS } from "../../../generated/ctikz/options"
import { LIBRARY } from "../../../generated/ctikz/library"
import { toRgb } from "../../ctikz/color"
import { type Affected, classKeyComponents } from "../../ctikz/classKeys"
import { circuitikzValue, keysRead } from "../../ctikz/nodeDrawing"
import { choiceTargets, choiceValues, circuitikzChoiceValue, STYLE_CHOICES } from "../../ctikz/styleChoices"
import { isKnownDefault, offValue, valueName } from "../../ctikz/optionSwitches"
import { defaultOf, resetDefaults, setDefault } from "../../commands/settings"
import type { App } from "../../commands/app"
import { SectionHeaderProperty } from "../panel/inputs/sectionHeaderProperty"
import { DocumentSettings } from "./documentSettings"

/** Keys of the whole document with a number, and what they do */
const DOCUMENT_NUMBERS: { key: string; label: string; hint: string }[] = [
	{ key: "bipoles/thickness", label: "Bipole line thickness", hint: "relative to the line width" },
	{ key: "tripoles/thickness", label: "Tripole line thickness", hint: "relative to the line width" },
	{ key: "quadpoles/thickness", label: "Quadpole line thickness", hint: "relative to the line width" },
	{ key: "multipoles/thickness", label: "Multipole line thickness", hint: "relative to the line width" },
	{ key: "current arrow scale", label: "Current arrow scale", hint: "a larger value makes the arrows smaller" },
	{ key: "nodes width", label: "Pole size", hint: "relative to the length of a bipole" },
]
/** Keys of the voltages and currents of path components, see annotations.ts */
const ANNOTATION_NUMBERS: { key: string; label: string; hint: string }[] = [
	{
		key: "voltage/shift",
		label: "Voltage shift",
		hint: "moves the voltage away from the line, 1 is twice the distance",
	},
	{ key: "voltage/distance from node", label: "Voltage distance from the ends", hint: "of the line" },
	{
		key: "voltage/distance from line",
		label: "Voltage distance from the line",
		hint: "relative to the bipole length",
	},
	{ key: "voltage/bump a", label: "Voltage bump of sources", hint: "how far the voltage of a source is from it" },
	{ key: "voltage/bump b", label: "Bump of curved voltages", hint: "how much a European voltage arrow bends" },
	{ key: "voltage/european label distance", label: "European label distance", hint: "of the voltage label" },
	{ key: "voltage/american label distance", label: "American label distance", hint: "of the voltage label" },
	{ key: "voltage/straight label distance", label: "Straight label distance", hint: "of the voltage label" },
	{ key: "current/distance", label: "Current arrow position", hint: "along the line beside the symbol" },
]

// `bipoles/length` isn't offered: a scaled path component writes its own length, so a global one wouldn't scale it

/**
 * The range of a number, by its key or the end of it. Outside of them LaTeX fails (a scale of 0, transistors at 10), an
 * arrow gets longer than its line (a small arrow scale), or CircuiTikZ has no direction left to place a voltage (a
 * distance of 1 from the ends).
 */
const LIMITS: Record<string, [min: number, max: number]> = {
	"scale": [0.1, 5],
	"thickness": [0, 20],
	"current arrow scale": [4, 100],
	"nodes width": [0.01, 1],
	"voltage/shift": [-10, 10],
	"voltage/distance from node": [0, 0.99],
	"voltage/distance from line": [0, 5],
	"voltage/bump a": [0.1, 10],
	"voltage/bump b": [0, 10],
	"voltage/european label distance": [-10, 10],
	"voltage/american label distance": [-10, 10],
	"voltage/straight label distance": [-10, 10],
	"current/distance": [0, 1],
}

const DOCUMENT_COLORS: { key: string; label: string }[] = [{ key: "open poles fill", label: "Fill of open poles" }]

/** An on/off option of the library components, as a global default */
interface OptionDefault {
	key: string
	onValue: OptionValue
	label: string
	components: string[]
}

/** A choice between values of one key, as a global default */
interface ValueChoiceDefault {
	key: string
	label: string
	/** the value and how the library calls it */
	values: Map<OptionValue, string>
	circuitikz?: OptionValue
	components: string[]
}

/**
 * The dialog for the global defaults: the whole document, CircuiTikZ's classes (scale, thickness and fill of e.g. all
 * resistors) and the options of the library components. Every change is drawn at once and is one undo step.
 */
export class GlobalDefaultsDialog {
	private modal: Modal
	/** show the current values, one for each field */
	private refreshers: (() => void)[] = []
	private built = false

	private readonly documentSettings: DocumentSettings

	constructor(private readonly app: App) {
		const { editor } = app
		this.documentSettings = new DocumentSettings(editor)
		// also e.g. after an undo while it is open
		editor.document.subscribe((changes) => {
			if (changes.some(({ type }) => type === "setting")) this.refresh()
		})
		document.getElementById("globalDefaultsButton").addEventListener("click", () => this.open())

		const element = document.getElementById("globalDefaultsModal")
		this.modal = new Modal(element)
		// a <dialog>, since Bootstrap doesn't support a modal on top of another one
		const confirmation = document.getElementById("globalDefaultsConfirmReset") as HTMLDialogElement
		document.getElementById("globalDefaultsReset").addEventListener("click", () => {
			// Escape keeps the last value
			confirmation.returnValue = ""
			confirmation.showModal()
		})
		// Escape should only close the confirmation, not the modal around it
		confirmation.addEventListener("keydown", (ev) => ev.stopPropagation())
		confirmation.addEventListener("close", () => {
			if (confirmation.returnValue === "reset") {
				this.resetAll()
			}
		})
	}

	private resetAll() {
		resetDefaults(this.app.editor.document)
		this.changed()
	}

	private open() {
		// as for every change of a property: a component that is being placed isn't part of the circuit yet
		this.app.toolbox.switchTo(this.app.selectTool)
		if (!this.built) {
			this.build()
			this.built = true
		}
		this.refresh()
		this.modal.show()
	}

	/** Shows the current global defaults */
	private refresh() {
		this.documentSettings.refresh()
		for (const refresh of this.refreshers) {
			refresh()
		}
	}

	private changed() {
		this.app.editor.history.commit()
	}

	private set(key: string, value: OptionValue | undefined) {
		setDefault(this.app.editor.document, key, value)
		this.changed()
	}

	private build() {
		this.buildDocument(document.getElementById("globalDefaultsDocument"))
		this.buildClasses(document.getElementById("globalDefaultsClasses"))
		this.buildOptions(document.getElementById("globalDefaultsOptions"))
	}

	private buildDocument(pane: HTMLElement) {
		const addChoice = (element: HTMLElement, code: string) => {
			const label = element.querySelector("label")
			if (label && !label.querySelector("code")) {
				label.classList.add("gap-3")
				label.appendChild(keyCode(code))
			}
			pane.appendChild(element)
		}
		pane.appendChild(new SectionHeaderProperty("Document font size").getHTMLElement())
		const fontNote = document.createElement("p")
		fontNote.classList.add("small", "text-body-secondary", "mb-1")
		fontNote.textContent =
			"Choose the font size of the LaTeX document that will contain the circuit, so that texts have the right " +
			"size here. It isn't exported."
		pane.appendChild(fontNote)
		addChoice(this.documentSettings.baseFontSizeElement, "\\documentclass[…pt]")

		pane.appendChild(new SectionHeaderProperty("Voltages and labels").getHTMLElement())
		for (const { property, key } of this.documentSettings.globalOptionProperties) {
			addChoice(property.getHTMLElement(), key)
		}
		pane.appendChild(new SectionHeaderProperty("Sizes").getHTMLElement())
		for (const { key, label, hint } of DOCUMENT_NUMBERS) {
			pane.appendChild(this.row(label, key, this.numberField(key), `${rangeText(key)}, ${hint}`))
		}
		pane.appendChild(new SectionHeaderProperty("Placement of voltages and currents").getHTMLElement())
		const note = document.createElement("p")
		note.classList.add("small", "text-body-secondary", "mb-1")
		note.textContent =
			"A component that sets a value in its properties keeps it. Some components have values of their own in " +
			"CircuiTikZ, e.g. the generic bipoles for the distance from the ends: they keep them, too."
		pane.appendChild(note)
		for (const { key, label, hint } of ANNOTATION_NUMBERS) {
			pane.appendChild(this.row(label, key, this.numberField(key), `${rangeText(key)}, ${hint}`))
		}
		pane.appendChild(new SectionHeaderProperty("Colors").getHTMLElement())
		for (const { key, label } of DOCUMENT_COLORS) {
			pane.appendChild(this.row(label, key, this.colorField(key), ""))
		}
	}

	private buildClasses(pane: HTMLElement) {
		const affected = classKeyComponents()
		const classes = new Set([...affected.keys()].map((key) => key.slice(0, key.lastIndexOf("/"))))
		// "default" is the class of the shapes without one
		const names = [...classes].sort((a, b) =>
			a == "default" ? 1
			: b == "default" ? -1
			: a.localeCompare(b)
		)

		const intro = document.createElement("p")
		intro.innerHTML =
			"CircuiTikZ sorts the components into classes, each with the keys <code>&lt;class&gt;/scale</code>, " +
			"<code>&lt;class&gt;/thickness</code> and <code>&lt;class&gt;/fill</code>, e.g. " +
			"<code>\\ctikzset{resistors/scale=1.5}</code>. Scale and thickness are relative: 1 is the size of " +
			"CircuiTikZ, an empty thickness is the one of the bipoles, tripoles, … in the Document tab."
		pane.appendChild(intro)

		const table = document.createElement("table")
		table.classList.add("table", "align-middle")
		table.innerHTML =
			"<thead><tr><th>Class</th><th>Components</th>" +
			["scale", "thickness", "fill"]
				.map((key) => `<th>${key[0].toUpperCase() + key.slice(1)} <code>&lt;class&gt;/${key}</code></th>`)
				.join("") +
			"</tr></thead>"
		const body = document.createElement("tbody")
		for (const name of names) {
			// every component that has a thickness or a fill has a scale, too
			const { always, withOption } = affected.get(`${name}/scale`)
			const tr = document.createElement("tr")
			const nameCell = document.createElement("th")
			nameCell.appendChild(keyCode(name))
			if (name == "default") {
				nameCell.append(" (others)")
			}
			tr.appendChild(nameCell)
			const list = document.createElement("td")
			list.classList.add("small", "text-body-secondary")
			list.textContent = always.slice(0, 4).join(", ") + (always.length + withOption.length > 4 ? ", …" : "")
			list.title = listComponents(affected.get(`${name}/scale`))
			tr.appendChild(list)
			for (const [suffix, field] of [
				["scale", (key: string) => this.numberField(key)],
				["thickness", (key: string) => this.numberField(key)],
				["fill", (key: string) => this.colorField(key)],
			] as const) {
				const key = `${name}/${suffix}`
				const cell = document.createElement("td")
				cell.classList.add("text-nowrap")
				// not every key changes something, e.g. no fill for batteries
				if (affected.has(key)) {
					cell.title = `\\ctikzset{${key}=…}${suffix == "fill" ? "" : ` (${rangeText(key)})`} for ${listComponents(affected.get(key))}`
					cell.appendChild(field(key))
				}
				tr.appendChild(cell)
			}
			body.appendChild(tr)
		}
		table.appendChild(body)
		pane.appendChild(table)
	}

	private buildOptions(pane: HTMLElement) {
		const intro = document.createElement("p")
		intro.textContent =
			"Options which CircuiTikZ can switch off again, and styles, for every component that has them. Hover over " +
			"a row to see which components these are. A component can still set its own value in the properties."
		pane.appendChild(intro)

		const groups = new Map<string, (OptionDefault | ValueChoiceDefault)[]>()
		const byKey = new Map<string, OptionDefault | ValueChoiceDefault>()
		const add = (group: string, entry: OptionDefault | ValueChoiceDefault) => {
			byKey.set(entry.key, entry)
			groups.set(group, [...(groups.get(group) ?? []), entry])
		}
		for (const component of LIBRARY) {
			for (const option of component.options) {
				const [key, onValue] = parseOption(option.name)
				if (offValue(option.name) === undefined || !isKnownDefault(key, onValue)) {
					continue
				}
				const known = byKey.get(key)
				if (known) {
					known.components.push(component.name)
				} else {
					add(component.group, {
						key,
						onValue,
						label: option.displayName ?? key,
						components: [component.name],
					})
				}
			}
			for (const choice of component.choices) {
				const parsed = choice.options.map((option) => parseOption(option.name))
				const key = parsed[0]?.[0]
				if (
					!choice.selectNone ||
					parsed.some(([other, value]) => other !== key || typeof value === "boolean")
				) {
					continue
				}
				let known = byKey.get(key) as ValueChoiceDefault | undefined
				if (!known) {
					known = {
						key,
						label: choice.displayName,
						values: new Map(),
						circuitikz: circuitikzValue(component.type, component.id, key),
						components: [],
					}
					add(component.group, known)
				}
				known.components.push(component.name)
				const values = known.values
				choice.options.forEach((option, i) => {
					values.set(parsed[i][1], option.displayName ?? String(parsed[i][1]))
				})
			}
		}
		// a style goes into the group with most of the components it changes, e.g. the thyristor style into Diodes
		for (const { key, label } of STYLE_CHOICES) {
			const { params, shapes } = choiceTargets(key)
			const affected = LIBRARY.filter(
				(component) =>
					shapes.has(component.id) ||
					keysRead(component.type, component.id, []).some((read) => params.has(read))
			)
			const counts = new Map<string, number>()
			affected.forEach((component) => counts.set(component.group, (counts.get(component.group) ?? 0) + 1))
			const group = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
			if (group) {
				add(group, {
					key,
					label,
					values: new Map(choiceValues(key).map((value) => [value, valueName(key, value)])),
					circuitikz: circuitikzChoiceValue(key),
					components: affected.map((component) => component.name),
				})
			}
		}
		// in the order of the library
		const order = [...new Set(LIBRARY.map((component) => component.group))]
		const sorted = [...groups].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
		for (const [group, entries] of sorted) {
			pane.appendChild(new SectionHeaderProperty(group).getHTMLElement())
			for (const entry of entries) {
				const tooltip = `for ${entry.components.join(", ")}`
				const field = "values" in entry ? this.choiceField(entry) : this.switchField(entry.key, entry.onValue)
				pane.appendChild(this.row(entry.label, entry.key, field, tooltip))
			}
		}
	}

	/** A labelled row of the Document and Options tabs, with the key it sets */
	private row(label: string, key: string, field: HTMLElement, tooltip: string): HTMLElement {
		const row = document.createElement("div")
		row.classList.add("input-group", "my-2")
		row.title = tooltip
		const labelElement = document.createElement("span")
		labelElement.classList.add("input-group-text", "flex-grow-1", "gap-3")
		labelElement.append(label, keyCode(key))
		row.appendChild(labelElement)
		row.append(...field.children)
		return row
	}

	/** A number; empty is CircuiTikZ's value, which the placeholder shows */
	private numberField(key: string): HTMLElement {
		const group = document.createElement("div")
		group.classList.add("input-group", "flex-nowrap")
		const circuitikz = DEFAULTS[key] ?? ANNOTATION_SETTINGS[key]
		const input = document.createElement("input")
		input.type = "number"
		input.step = "any"
		const [min, max] = limitsOf(key)
		input.min = String(min)
		input.max = String(max)
		input.classList.add("form-control")
		input.style.maxWidth = "8rem"
		input.style.minWidth = "5rem"
		input.placeholder = String(circuitikz)
		input.setAttribute("aria-label", key)
		input.addEventListener("change", () => {
			const text = input.value.trim()
			// a browser gives an empty text for something that isn't a number, too
			if (input.validity.badInput) {
				this.refresh()
				return
			}
			// TeX's lengths have about five decimals
			const value = text === "" ? undefined : Number(Math.min(Math.max(Number(text), min), max).toFixed(4))
			this.set(key, value === circuitikz ? undefined : value)
		})
		const reset = this.resetButton(key)
		group.append(input, reset)
		this.refreshers.push(() => {
			const value = defaultOf(this.app.editor.document, key)
			input.value = typeof value === "number" ? String(value) : ""
			reset.disabled = value === undefined
		})
		return group
	}

	/** A color, saved as xcolor's `rgb,255:red,R;green,G;blue,B`; unchecked is CircuiTikZ's */
	private colorField(key: string): HTMLElement {
		const group = document.createElement("div")
		group.classList.add("input-group", "flex-nowrap", "justify-content-end")
		const enablerContainer = document.createElement("div")
		enablerContainer.classList.add("input-group-text")
		const enabler = document.createElement("input")
		enabler.type = "checkbox"
		enabler.classList.add("form-check-input", "mt-0")
		enabler.title = `Own color (CircuiTikZ: ${DEFAULTS[key]})`
		enablerContainer.appendChild(enabler)
		const input = document.createElement("input")
		input.type = "color"
		input.classList.add("form-control", "form-control-color")
		// as wide as the swatch, also in a row, where a form control takes the rest
		input.style.flex = "0 0 3rem"
		// the app's style gives it 100% of a height that the rows and cells here don't set: it stretches instead
		input.style.height = "auto"
		input.setAttribute("aria-label", key)
		const write = () => {
			const [r, g, b] = [1, 3, 5].map((i) => parseInt(input.value.slice(i, i + 2), 16))
			this.set(key, enabler.checked ? `rgb,255:red,${r};green,${g};blue,${b}` : undefined)
		}
		enabler.addEventListener("change", write)
		input.addEventListener("change", () => {
			enabler.checked = true
			write()
		})
		group.append(enablerContainer, input)
		this.refreshers.push(() => {
			const value = defaultOf(this.app.editor.document, key)
			enabler.checked = value !== undefined
			let rgb = [0, 0, 0]
			try {
				rgb = toRgb(String(value ?? DEFAULTS[key] ?? "white"), [0, 0, 0])
			} catch {
				// a color the drawing doesn't know: it is kept, the field shows black
			}
			input.value =
				"#" +
				rgb
					.map((v) =>
						Math.round(v * 255)
							.toString(16)
							.padStart(2, "0")
					)
					.join("")
		})
		return group
	}

	/** An on/off option; CircuiTikZ has it off */
	private switchField(key: string, onValue: OptionValue): HTMLElement {
		const group = document.createElement("div")
		const container = document.createElement("div")
		container.classList.add("input-group-text", "form-switch")
		const input = document.createElement("input")
		input.type = "checkbox"
		input.setAttribute("role", "switch")
		input.classList.add("form-check-input", "m-0")
		input.setAttribute("aria-label", key)
		input.addEventListener("change", () => this.set(key, input.checked ? onValue : undefined))
		container.appendChild(input)
		group.appendChild(container)
		this.refreshers.push(() => {
			input.checked = defaultOf(this.app.editor.document, key) === onValue
		})
		return group
	}

	/** A choice between values of one key; the first entry is CircuiTikZ's */
	private choiceField(entry: ValueChoiceDefault): HTMLElement {
		const group = document.createElement("div")
		const select = document.createElement("select")
		select.classList.add("form-select")
		select.style.maxWidth = "16rem"
		select.setAttribute("aria-label", entry.key)
		const ownName =
			entry.values.get(entry.circuitikz) ??
			(entry.circuitikz === undefined ? "" : valueName(entry.key, entry.circuitikz))
		const options: [OptionValue | undefined, string][] = [
			[undefined, `CircuiTikZ (${ownName})`],
			...[...entry.values].filter(([value]) => value !== entry.circuitikz),
		]
		options.forEach(([, name], i) => {
			const option = document.createElement("option")
			option.value = String(i)
			option.textContent = name
			select.appendChild(option)
		})
		select.addEventListener("change", () => this.set(entry.key, options[Number(select.value)][0]))
		group.appendChild(select)
		this.refreshers.push(() => {
			const value = defaultOf(this.app.editor.document, entry.key)
			const index = options.findIndex(([option]) => option === value)
			select.value = String(Math.max(index, 0))
		})
		return group
	}

	private resetButton(key: string): HTMLButtonElement {
		const button = document.createElement("button")
		button.type = "button"
		button.classList.add("btn", "btn-outline-secondary", "material-symbols-outlined", "px-2")
		button.textContent = "restart_alt"
		button.title = "Use CircuiTikZ's value"
		button.setAttribute("aria-label", "Use CircuiTikZ's value")
		button.addEventListener("click", () => this.set(key, undefined))
		return button
	}
}

const limitsOf = (key: string) => LIMITS[key] ?? LIMITS[key.slice(key.lastIndexOf("/") + 1)]

const rangeText = (key: string) => limitsOf(key).join(" to ")

function listComponents({ always, withOption }: Affected): string {
	return [always.join(", "), withOption.length > 0 ? `with some options: ${withOption.join(", ")}` : ""]
		.filter(Boolean)
		.join("; ")
}

/** A `\ctikzset` key, shown next to its field */
function keyCode(key: string): HTMLElement {
	const code = document.createElement("code")
	code.classList.add("ms-auto", "small")
	code.textContent = key
	return code
}
