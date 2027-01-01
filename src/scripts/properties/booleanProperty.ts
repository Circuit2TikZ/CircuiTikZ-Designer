import { currentEditor, EditableProperty } from "../internal"

export class BooleanProperty extends EditableProperty<boolean> {
	private checkBox: HTMLInputElement
	private label: string
	private nullable: boolean
	private checkBoxState: number = 0 //0=unchecked, 1=indeterminate, 2=checked

	public constructor(label: string, initialValue?: boolean, nullable = false, tooltip = "", id: string = "") {
		super(initialValue, tooltip, id)
		this.label = label
		this.nullable = nullable
		this.checkBoxState =
			this.value == undefined || this.value == null ? 1
			: this.value ? 2
			: 0 //0=unchecked, 1=indeterminate, 2=checked
	}
	public eq(first: boolean, second: boolean): boolean {
		if (!this.nullable) {
			if (first == null || second == null) {
				return false
			}
		}
		return first == second
	}

	public buildHTML(): HTMLElement {
		let row = this.getRow()
		let col = document.createElement("div") as HTMLDivElement
		col.classList.add("col-12", "input-group", "my-0")
		{
			let labelElement = document.createElement("label") as HTMLLabelElement
			labelElement.classList.add("input-group-text", "flex-grow-1")
			labelElement.innerHTML = this.label || "CheckBox"
			col.appendChild(labelElement)

			let checkBoxContainer = document.createElement("div") as HTMLDivElement
			checkBoxContainer.classList.add("input-group-text", "form-switch")
			{
				this.checkBox = document.createElement("input") as HTMLInputElement
				this.checkBox.classList.add("form-check-input", "m-0")
				this.checkBox.setAttribute("type", "checkbox")
				this.checkBox.setAttribute("role", "switch")
				if (this.nullable) {
					//checkbox should cycle through checked, unchecked and indeterminate states

					this.checkBoxState =
						this.value == undefined || this.value == null ? 1
						: this.value ? 2
						: 0 //0=unchecked, 1=indeterminate, 2=checked
					this.checkBox.addEventListener("change", (ev) => {
						ev.preventDefault()

						this.checkBoxState = (this.checkBoxState + 1) % 3

						if (this.checkBoxState === 0) {
							this.checkBox.checked = false
							this.checkBox.indeterminate = false
							this.checkBox.style.backgroundImage = ""
							this.checkBox.style.backgroundPositionX = ""
						} else if (this.checkBoxState === 1) {
							this.checkBox.checked = false
							this.checkBox.indeterminate = true
							this.checkBox.style.backgroundImage = "var(--bs-form-check-bg-image)"
							this.checkBox.style.backgroundPositionX = "50%"
						} else if (this.checkBoxState === 2) {
							this.checkBox.checked = true
							this.checkBox.indeterminate = false
							this.checkBox.style.backgroundImage = ""
							this.checkBox.style.backgroundPositionX = ""
						}

						this.updateValue(this.checkBox.indeterminate ? null : this.checkBox.checked)
						currentEditor.history.commit()
					})
				} else {
					this.checkBox.addEventListener("change", (ev) => {
						this.updateValue(this.checkBox.checked)
						currentEditor.history.commit()
					})
				}

				if (this.value != null) {
					this.checkBox.checked = this.value
				} else {
					this.checkBox.indeterminate = true
					if (this.nullable) {
						this.checkBox.style.backgroundImage = "var(--bs-form-check-bg-image)"
						this.checkBox.style.backgroundPositionX = "50%"
					}
				}
				checkBoxContainer.appendChild(this.checkBox)
			}
			col.appendChild(checkBoxContainer)
		}
		row.appendChild(col)
		return row
	}

	protected disable(disabled = true): void {
		this.checkBox.disabled = disabled
	}

	public updateHTML(): void {
		if (this.checkBox) {
			if (this.value == null) {
				this.checkBoxState = 1
				this.checkBox.indeterminate = true
				this.checkBox.checked = false
			} else {
				this.checkBoxState = this.value ? 2 : 0
				this.checkBox.indeterminate = false
				this.checkBox.checked = this.value
			}
		}
	}

	public getMultiEditVersion(properties: BooleanProperty[]): BooleanProperty {
		let allEqual = this.equivalent(properties)

		const result = new BooleanProperty(
			this.label,
			allEqual ? this.value : null,
			this.nullable || !allEqual,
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
