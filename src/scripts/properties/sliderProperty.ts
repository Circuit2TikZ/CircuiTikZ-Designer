import * as SVG from "@svgdotjs/svg.js"
import { CanvasController, EditableProperty, Undo } from "../internal"

/** The values that can be typed. They can go beyond the slider, which only offers the usual ones. */
export interface TypedLimits {
	min: number
	max: number
	/** whether it is rounded to the steps of the slider, e.g. for the pins of a chip with two sides */
	steps?: boolean
}

/**
 * The largest factor of a size, e.g. of the scale, without a limit of its own. Most are multiples of 1.4 cm: LaTeX stops
 * with "Dimension too large" from about 200 to 400.
 */
export const MAX_FACTOR = 100

/** The largest length in pt without a limit of its own. LaTeX has lengths up to 16383 pt. */
export const MAX_LENGTH = 1000

export class SliderProperty extends EditableProperty<SVG.Number> {
	public eq(first: SVG.Number, second: SVG.Number): boolean {
		if (first == null || second == null) {
			return false
		}
		return first.eq(second)
	}

	private min: number
	private max: number
	private step: number

	private label: string
	private sliderInput: HTMLInputElement
	private numberInput: HTMLInputElement
	private unitLabel: HTMLLabelElement

	private fractionDigits: number
	private integerDigits: number
	private limits: TypedLimits | undefined

	public constructor(
		label: string,
		min: number,
		max: number,
		step: number,
		initalValue?: SVG.Number,
		limits?: TypedLimits,
		tooltip = "",
		id: string = ""
	) {
		super(initalValue, tooltip, id)
		this.label = label
		this.min = min
		this.max = max
		this.step = step
		this.limits = limits

		if (step > 0) {
			this.fractionDigits = 0
			let stepTemp = step
			while (stepTemp < 1) {
				stepTemp *= 10
				this.fractionDigits += 1
			}
		}

		this.integerDigits = 1
		let maxDigits = Math.max(Math.abs(min), Math.abs(max))
		while (maxDigits > 1) {
			this.integerDigits += 1
			maxDigits /= 10
		}
	}

	public buildHTML(): HTMLElement {
		let row = this.getRow()

		let col = document.createElement("div") as HTMLDivElement
		col.classList.add("col-12", "my-0", "input-group")

		let distanceLabel = document.createElement("label") as HTMLLabelElement
		distanceLabel.classList.add("input-group-text", "fs-6")
		distanceLabel.innerHTML = this.label
		distanceLabel.setAttribute("for", "labelDistanceSlider")
		col.appendChild(distanceLabel)

		this.sliderInput = document.createElement("input") as HTMLInputElement
		this.sliderInput.classList.add("form-range", "w-25", "flex-grow-1", "h-100", "px-2", "border")
		this.sliderInput.id = "labelDistanceSlider"
		this.sliderInput.type = "range"
		this.sliderInput.min = this.min.toString()
		this.sliderInput.max = this.max.toString()
		this.sliderInput.step = this.step.toString()
		this.sliderInput.value =
			!Number.isNaN(this.value.value) ? this.value.value.toString() : ((this.max - this.min) / 2).toString()
		col.appendChild(this.sliderInput)

		this.numberInput = document.createElement("input") as HTMLInputElement
		this.numberInput.classList.add("form-control", "fs-6")
		this.numberInput.style.minWidth = "4.5rem"
		this.numberInput.type = "number"
		this.numberInput.value = !Number.isNaN(this.value.value) ? this.value.value.toString() : "*"
		this.numberInput.min = (this.limits?.min ?? this.min).toString()
		this.numberInput.max = (this.limits?.max ?? this.max).toString()
		this.numberInput.step = this.step.toString()
		col.appendChild(this.numberInput)

		let sliderChanged = () => {
			this.updateValue(new SVG.Number(Number.parseFloat(this.sliderInput.value), this.value.unit))
			this.updateNumberInput()
		}
		let numberChanged = () => {
			let newValue = Number.parseFloat(this.numberInput.value)

			if (!isNaN(newValue)) {
				if (this.limits) {
					newValue = Math.min(Math.max(newValue, this.limits.min), this.limits.max)
				}
				this.updateValue(new SVG.Number(newValue, this.value.unit))
				this.updateSliderInput()
			}
		}

		this.numberInput.addEventListener("input", numberChanged)
		this.numberInput.addEventListener("focusout", () => {
			this.updateNumberInput()
			Undo.addState()
		})
		this.numberInput.addEventListener("mousedown", (ev) => {
			CanvasController.instance.draggingFromInput = this.numberInput
		})

		this.sliderInput.addEventListener("input", sliderChanged)
		this.sliderInput.addEventListener("change", () => {
			Undo.addState()
		})

		if (this.value.unit) {
			this.unitLabel = distanceLabel.cloneNode(true) as HTMLLabelElement
			this.unitLabel.innerText = this.value.unit
			col.appendChild(this.unitLabel)
		}

		this.updateNumberInput()
		this.updateSliderInput()

		row.appendChild(col)
		return row
	}

	protected disable(disabled = true): void {
		this.sliderInput.disabled = disabled
		this.numberInput.disabled = disabled
	}

	private updateNumberInput() {
		this.numberInput.value = !Number.isNaN(this.value.value) ? this.value.value.toString() : "*"
		if (this.unitLabel) {
			this.unitLabel.innerText = !Number.isNaN(this.value.value) ? this.value.unit : ""
		}
	}

	private updateSliderInput() {
		this.sliderInput.value = !Number.isNaN(this.value.value) ? this.value.value.toString() : "*"
		if (this.unitLabel) {
			this.unitLabel.innerText = !Number.isNaN(this.value.value) ? this.value.unit : ""
		}
	}

	public updateHTML(): void {
		if (this.sliderInput) {
			this.updateSliderInput()
			this.updateNumberInput()
		}
	}

	public getMultiEditVersion(properties: SliderProperty[]): SliderProperty {
		let allEqual = this.equivalent(properties)
		const first = properties[0]
		const result = new SliderProperty(
			this.label,
			this.min,
			this.max,
			this.step,
			allEqual ? properties[0].value : new SVG.Number(NaN, first.value.unit),
			this.limits,
			this.tooltip,
			this.id
		)

		result.addChangeListener((ev) => {
			for (const property of properties) {
				property.updateValue(ev.value, true, true)
			}
		})
		result.getHTMLElement()
		return result
	}
}
