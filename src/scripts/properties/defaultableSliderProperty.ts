import { CanvasController, currentEditor, EditableProperty, type TypedLimits } from "../internal"

/**
 * A number which can follow a global default, e.g. the voltage shift of a component: the value is null while it follows
 * the default. The slider and the field always show the value that is drawn. The number is grey while it follows the
 * default, and the reset button makes it follow the default again.
 */
export class DefaultableSliderProperty extends EditableProperty<number | null> {
	protected label: string
	protected sliderInput: HTMLInputElement
	protected numberInput: HTMLInputElement
	protected resetButton: HTMLButtonElement

	/**
	 * @param resolveDefault the value while it follows the default, e.g. from the global defaults
	 * @param limits of a typed value. Without them, any number can be typed.
	 */
	public constructor(
		label: string,
		public readonly min: number,
		public readonly max: number,
		public readonly step: number,
		initialValue: number | null,
		private readonly resolveDefault: () => number,
		public readonly limits?: TypedLimits,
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
		col.classList.add("col-12", "my-0", "input-group", "flex-nowrap")

		const labelElement = document.createElement("label")
		labelElement.classList.add("input-group-text", "fs-6")
		labelElement.innerHTML = this.label
		col.appendChild(labelElement)

		this.sliderInput = document.createElement("input")
		this.sliderInput.classList.add("form-range", "w-25", "flex-grow-1", "h-auto", "px-2", "border")
		this.sliderInput.type = "range"
		this.sliderInput.min = String(this.min)
		this.sliderInput.max = String(this.max)
		this.sliderInput.step = String(this.step)
		this.sliderInput.addEventListener("input", () => this.setTo(Number.parseFloat(this.sliderInput.value)))
		this.sliderInput.addEventListener("change", () => currentEditor.history.commit())
		col.appendChild(this.sliderInput)

		this.numberInput = document.createElement("input")
		this.numberInput.classList.add("form-control", "fs-6")
		// the slider gets the rest of the line
		this.numberInput.style.flex = "0 0 4.5rem"
		this.numberInput.type = "number"
		this.numberInput.min = String((this.limits ?? this).min)
		this.numberInput.max = String((this.limits ?? this).max)
		this.numberInput.step = String(this.step)
		this.numberInput.addEventListener("input", () => {
			const value = Number.parseFloat(this.numberInput.value)
			if (Number.isNaN(value)) {
				return
			}
			this.setTo(this.limit(value))
		})
		this.numberInput.addEventListener("focusout", () => {
			this.updateHTML()
			currentEditor.history.commit()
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
			currentEditor.history.commit()
		})
		col.appendChild(this.resetButton)

		row.appendChild(col)
		this.updateHTML()
		return row
	}

	/** The value that the property gets for a typed one */
	public limit(value: number): number {
		if (!this.limits) {
			return value
		}
		const { min, max, steps } = this.limits
		const limited = Math.min(Math.max(value, min), max)
		return steps ? min + Math.round((limited - min) / this.step) * this.step : limited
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

	/** Whether the number is shown as a default */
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
		this.numberInput.classList.toggle("text-body-tertiary", this.followsDefault)
		this.numberInput.title = this.followsDefault ? "Follows the global default" : ""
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
			first.limits,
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

	/** The members can have different limits, e.g. a gate that has at most 16 inputs: setTo limits the value for each one */
	public limit(value: number): number {
		return value
	}

	protected setTo(value: number) {
		for (const member of this.members) {
			member.updateValue(member.limit(value), true)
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
