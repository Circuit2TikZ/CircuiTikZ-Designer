import { CanvasController, EditableProperty, Undo } from "../internal"

/**
 * A number which can follow a global default, e.g. the voltage shift of a component: the value is null while it follows
 * the default. The slider and the field always show the value that is drawn; while it follows the default, the label
 * says so, and the reset button makes it follow the default again.
 */
export class DefaultableSliderProperty extends EditableProperty<number | null> {
	protected label: string
	protected labelNote: HTMLSpanElement
	protected sliderInput: HTMLInputElement
	protected numberInput: HTMLInputElement
	protected resetButton: HTMLButtonElement

	/**
	 * @param resolveDefault the value while it follows the default, e.g. from the global defaults
	 * @param restrictToRange whether a typed value is limited to min and max, too
	 */
	public constructor(
		label: string,
		public readonly min: number,
		public readonly max: number,
		public readonly step: number,
		initialValue: number | null,
		private readonly resolveDefault: () => number,
		public readonly restrictToRange = false,
		tooltip = "",
		id = ""
	) {
		super(initialValue, tooltip, id)
		this.label = label
	}

	/** The value that is drawn */
	public get effective(): number {
		return this.value ?? this.resolveDefault()
	}

	public eq(first: number | null, second: number | null): boolean {
		return first === second
	}

	public buildHTML(): HTMLElement {
		const row = this.getRow()
		const col = document.createElement("div")
		col.classList.add("col-12", "my-0", "input-group")

		const labelElement = document.createElement("label")
		// on a line of its own: with "(default)" it leaves no room for the fields
		labelElement.classList.add("input-group-text", "fs-6", "w-100", "rounded-top", "rounded-bottom-0")
		labelElement.innerHTML = this.label
		this.labelNote = document.createElement("span")
		this.labelNote.classList.add("text-body-secondary", "ms-1")
		this.labelNote.textContent = "(default)"
		labelElement.appendChild(this.labelNote)
		col.appendChild(labelElement)

		this.sliderInput = document.createElement("input")
		this.sliderInput.classList.add(
			"form-range",
			"w-25",
			"flex-grow-1",
			"h-auto",
			"px-2",
			"border",
			"border-top-0",
			"rounded-0"
		)
		this.sliderInput.type = "range"
		this.sliderInput.min = String(this.min)
		this.sliderInput.max = String(this.max)
		this.sliderInput.step = String(this.step)
		this.sliderInput.addEventListener("input", () => this.setTo(Number.parseFloat(this.sliderInput.value)))
		this.sliderInput.addEventListener("change", () => Undo.addState())
		col.appendChild(this.sliderInput)

		this.numberInput = document.createElement("input")
		this.numberInput.classList.add("form-control", "fs-6")
		this.numberInput.style.minWidth = "4.5rem"
		this.numberInput.type = "number"
		this.numberInput.min = String(this.min)
		this.numberInput.max = String(this.max)
		this.numberInput.step = String(this.step)
		this.numberInput.addEventListener("input", () => {
			let value = Number.parseFloat(this.numberInput.value)
			if (Number.isNaN(value)) {
				return
			}
			if (this.restrictToRange) {
				value = Math.min(Math.max(value, this.min), this.max)
			}
			this.setTo(value)
		})
		this.numberInput.addEventListener("focusout", () => {
			this.updateHTML()
			Undo.addState()
		})
		this.numberInput.addEventListener("mousedown", () => {
			CanvasController.instance.draggingFromInput = this.numberInput
		})
		col.appendChild(this.numberInput)

		this.resetButton = document.createElement("button")
		this.resetButton.type = "button"
		this.resetButton.classList.add("btn", "btn-outline-secondary", "material-symbols-outlined", "px-2")
		this.resetButton.textContent = "restart_alt"
		this.resetButton.title = "Use the global default"
		this.resetButton.setAttribute("aria-label", "Use the global default")
		this.resetButton.addEventListener("click", () => {
			this.reset()
			Undo.addState()
		})
		col.appendChild(this.resetButton)

		row.appendChild(col)
		this.updateHTML()
		return row
	}

	/** Sets the value on the component */
	protected setTo(value: number) {
		this.updateValue(value)
		this.updateHTML()
	}

	/** Makes the value follow the default again */
	protected reset() {
		this.updateValue(null, true)
	}

	protected disable(disabled = true): void {
		this.sliderInput.disabled = disabled
		this.numberInput.disabled = disabled
		this.resetButton.disabled = disabled || !this.isSetAnywhere
	}

	/** Whether the reset button has something to do */
	protected get isSetAnywhere(): boolean {
		return this.value !== null
	}

	/** Whether the label says "(default)" */
	protected get followsDefault(): boolean {
		return this.value === null
	}

	/** The value which the fields show, NaN if the selected components are drawn with different ones */
	protected get shown(): number {
		return this.effective
	}

	/** Also call it when the global defaults change: the fields show what they mean */
	public updateHTML(): void {
		if (!this.sliderInput) {
			return
		}
		const shown = this.shown
		if (!Number.isNaN(shown)) {
			this.sliderInput.value = String(shown)
		}
		// keep what is being typed, e.g. "0." on the way to "0.5"
		if (document.activeElement !== this.numberInput || Number.isNaN(shown)) {
			this.numberInput.value = Number.isNaN(shown) ? "" : String(shown)
		}
		this.numberInput.placeholder = Number.isNaN(shown) ? "*" : ""
		this.labelNote.hidden = !this.followsDefault
		this.resetButton.disabled = this.disabled || !this.isSetAnywhere
	}

	public getMultiEditVersion(properties: DefaultableSliderProperty[]): DefaultableSliderProperty {
		const result = new MultiDefaultableSliderProperty(this, properties)
		result.getHTMLElement()
		return result
	}
}

/** The slider of several components: the fields are empty if they are drawn with different values */
class MultiDefaultableSliderProperty extends DefaultableSliderProperty {
	public constructor(
		first: DefaultableSliderProperty,
		private readonly members: DefaultableSliderProperty[]
	) {
		super(
			first["label"],
			first.min,
			first.max,
			first.step,
			null,
			() => members[0].effective,
			first.restrictToRange,
			first["tooltip"],
			first.id
		)
	}

	public get effective(): number {
		return this.members[0].effective
	}

	protected get shown(): number {
		return this.members.every((member) => member.effective === this.members[0].effective) ? this.effective : NaN
	}

	protected get isSetAnywhere(): boolean {
		return this.members.some((member) => member.value !== null)
	}

	protected get followsDefault(): boolean {
		return this.members.every((member) => member.value === null)
	}

	protected setTo(value: number) {
		for (const member of this.members) {
			member.updateValue(value, true)
		}
		this.updateHTML()
	}

	protected reset() {
		for (const member of this.members) {
			member.updateValue(null, true)
		}
		this.updateHTML()
	}
}
