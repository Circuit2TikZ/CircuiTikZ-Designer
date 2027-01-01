import { type PinLabel, pinTextProblem, type SetPinLabel } from "../ctikz/pinLabels"
import { CanvasController, currentEditor, EditableProperty } from "../internal"

/** A text inside of a symbol in one row, for a pin with buttons for the clock wedge and the negation circle */
export class PinLabelProperty extends EditableProperty<SetPinLabel> {
	private input: HTMLInputElement
	private buttons: Partial<Record<"clock" | "negated", HTMLButtonElement>> = {}
	private invalidDiv: HTMLDivElement

	/**
	 * @param resolveDefault what is drawn if nothing is set, e.g. the "D" of a D flip-flop
	 * @param problemOf what is wrong with a text, or ""
	 * @param isPin whether it is the label of a pin
	 */
	public constructor(
		private readonly label: string,
		private readonly resolveDefault: () => PinLabel,
		id = "",
		private readonly problemOf = pinTextProblem,
		private readonly isPin = true
	) {
		super({}, "", id)
	}

	public eq(first: SetPinLabel, second: SetPinLabel): boolean {
		return first.text === second.text && first.clock === second.clock && first.negated === second.negated
	}

	/** The labels that are changed by this property: more than one if several components are selected */
	protected get members(): PinLabelProperty[] {
		return [this]
	}

	/** What is drawn */
	public get effective(): PinLabel {
		// JSON leaves out undefined values, a spread doesn't
		const { text, clock, negated } = this.value
		const other = this.resolveDefault()
		return { text: text ?? other.text, clock: clock ?? other.clock, negated: negated ?? other.negated }
	}

	/** Sets a part of the label. If it is what is drawn anyway, nothing is saved. */
	private set<K extends keyof PinLabel>(part: K, value: PinLabel[K]) {
		const { [part]: _, ...rest } = this.value
		const isDefault = this.resolveDefault()[part] === value
		this.updateValue(isDefault ? rest : { ...rest, [part]: value }, true)
	}

	public buildHTML(): HTMLElement {
		const row = this.getRow()
		const col = document.createElement("div")
		col.classList.add("col-12", "input-group", "has-validation", "my-0")

		const labelSpan = document.createElement("span")
		labelSpan.classList.add("input-group-text")
		labelSpan.textContent = this.label
		col.appendChild(labelSpan)

		this.input = document.createElement("input")
		this.input.type = "text"
		this.input.classList.add("form-control")
		this.input.setAttribute("aria-label", this.isPin ? `Text of ${this.label.toLowerCase()}` : this.label)
		this.input.title = "LaTeX text, e.g. $Q_1$ for a formula or \\ctikztextnot{Q} for a line above it"
		this.input.addEventListener("mousedown", () => {
			CanvasController.instance.draggingFromInput = this.input
		})
		this.input.addEventListener("input", () => {
			const text = this.input.value.trim()
			const problem = this.problemOf(text)
			this.showProblem(problem)
			if (problem === "") {
				for (const member of this.members) {
					member.set("text", text)
				}
			}
		})
		this.input.addEventListener("focusout", () => {
			// shows the last valid text
			this.showProblem("")
			this.updateHTML()
			currentEditor.history.commit()
		})
		col.appendChild(this.input)

		const createButton = (part: "clock" | "negated", symbol: string, name: string) => {
			const button = document.createElement("button")
			button.type = "button"
			button.classList.add("btn", "btn-outline-secondary", "px-2")
			button.textContent = symbol
			button.title = name
			button.setAttribute("aria-label", `${name}, ${this.label.toLowerCase()}`)
			button.addEventListener("click", () => {
				const on = !this.members.every((member) => member.effective[part])
				for (const member of this.members) {
					member.set(part, on)
				}
				this.updateHTML()
				currentEditor.history.commit()
			})
			col.appendChild(button)
			return button
		}
		if (this.isPin) {
			this.buttons = {
				clock: createButton("clock", "▷", "Clock input"),
				negated: createButton("negated", "○", "Negated"),
			}
		}

		this.invalidDiv = document.createElement("div")
		this.invalidDiv.classList.add("invalid-feedback")
		col.appendChild(this.invalidDiv)

		row.appendChild(col)
		this.updateHTML()
		return row
	}

	private showProblem(problem: string) {
		this.input.classList.toggle("is-invalid", problem !== "")
		this.invalidDiv.textContent = problem
	}

	protected disable(disabled = true): void {
		for (const element of [this.input, ...Object.values(this.buttons)]) {
			element.disabled = disabled
		}
	}

	public updateHTML(): void {
		if (!this.input) {
			return
		}
		const labels = this.members.map((member) => member.effective)
		const isSame = labels.every(({ text }) => text === labels[0].text)
		// not while the user is typing: spaces at the end would vanish
		if (document.activeElement !== this.input) {
			this.input.value = isSame ? labels[0].text : ""
		}
		this.input.placeholder = isSame ? "" : "different texts"
		for (const [part, button] of Object.entries(this.buttons)) {
			const on = labels.every((label) => label[part as "clock" | "negated"])
			button.classList.toggle("active", on)
			button.setAttribute("aria-pressed", String(on))
		}
	}

	public getMultiEditVersion(properties: PinLabelProperty[]): PinLabelProperty {
		const result = new MultiPinLabelProperty(this.label, properties, this.id, this.problemOf, this.isPin)
		result.getHTMLElement()
		return result
	}
}

/** The same pin of several components */
class MultiPinLabelProperty extends PinLabelProperty {
	public constructor(
		label: string,
		private readonly properties: PinLabelProperty[],
		id: string,
		problemOf: (text: string) => string,
		isPin: boolean
	) {
		super(label, () => properties[0].effective, id, problemOf, isPin)
	}

	protected get members(): PinLabelProperty[] {
		return this.properties
	}
}
