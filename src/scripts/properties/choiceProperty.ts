import { currentEditor, EditableProperty } from "../internal"

export type ChoiceEntry = {
	key: string
	name: string
}

const indeterminateChoice: ChoiceEntry = { key: "undetermined", name: "choose one" }

export class ChoiceProperty<T extends ChoiceEntry> extends EditableProperty<T> {
	private label: string
	private selectElement: HTMLSelectElement
	private choiceOptions: T[]

	public get entries(): T[] {
		return this.choiceOptions
	}

	public constructor(label: string, choiceOptions: T[], initialValue?: T, tooltip = "", id: string = "") {
		super(initialValue, tooltip, id)
		this.label = label
		this.choiceOptions = choiceOptions
	}
	public eq(first: T, second: T): boolean {
		return first.key == second.key
	}
	/**
	 * With several selected components, the value can be the entry of another component: takes its own one with the same
	 * key, which has everything that the component needs.
	 */
	public updateValue(newVal: T, updateHTML = false, notifyEventListeners = true) {
		const own = this.choiceOptions.find((entry) => entry.key == newVal.key)
		super.updateValue(own ?? newVal, updateHTML, notifyEventListeners)
	}
	public buildHTML(): HTMLElement {
		let row = this.getRow()

		let col = document.createElement("div") as HTMLDivElement
		col.classList.add("col-12", "input-group", "my-0")
		{
			let anchorLabel = document.createElement("label") as HTMLLabelElement
			anchorLabel.classList.add("input-group-text")
			anchorLabel.innerHTML = this.label
			col.appendChild(anchorLabel)

			this.selectElement = document.createElement("select") as HTMLSelectElement
			this.selectElement.classList.add("form-select")
			this.selectElement.name = "anchor"
			for (let index = 0; index < this.choiceOptions.length; index++) {
				const labelKey = this.choiceOptions[index].key
				const labelName = this.choiceOptions[index].name

				let optionElement = document.createElement("option") as HTMLOptionElement
				optionElement.value = labelKey
				optionElement.innerHTML = labelName
				optionElement.selected = this.value ? labelKey == this.value.key : false
				this.selectElement.appendChild(optionElement)
			}

			this.selectElement.addEventListener("change", (ev) => {
				this.updateValue(this.choiceOptions.find((el) => el.key == this.selectElement.value))
				currentEditor.history.commit()
			})
			col.appendChild(this.selectElement)
		}
		row.appendChild(col)
		return row
	}

	protected disable(disabled = true): void {
		this.selectElement.disabled = disabled
	}

	/** Changes the name of an entry, e.g. what "default" means */
	public renameEntry(key: string, name: string) {
		const entry = this.choiceOptions.find((entry) => entry.key == key)
		if (!entry || entry.name == name) {
			return
		}
		entry.name = name
		const optionElement = [...(this.selectElement?.options ?? [])].find((option) => option.value == key)
		if (optionElement) {
			optionElement.textContent = name
		}
	}
	public updateHTML(): void {
		if (this.selectElement) {
			for (const optionElement of this.selectElement.children) {
				;(optionElement as HTMLOptionElement).selected =
					(optionElement as HTMLOptionElement).value == this.value.key
			}
		}
	}

	public getMultiEditVersion(properties: ChoiceProperty<T>[]): ChoiceProperty<T> {
		let allEqual = this.equivalent(properties)

		const result = new ChoiceProperty<T>(
			this.label,
			allEqual ? this.choiceOptions : [indeterminateChoice as T, ...this.choiceOptions],
			allEqual ? properties[0].value : (indeterminateChoice as T),
			this.tooltip,
			this.id
		)

		result.addChangeListener((ev) => {
			if (ev.previousValue.key == indeterminateChoice.key) {
				// "choose one" is only shown until something is chosen
				result.selectElement.firstElementChild.remove()
			}
			for (const property of properties) {
				property.updateValue(ev.value, true, true)
			}
		})
		result.getHTMLElement()
		return result
	}
}
