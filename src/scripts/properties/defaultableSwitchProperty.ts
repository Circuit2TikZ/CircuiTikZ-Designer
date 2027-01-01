import { currentEditor, EditableProperty } from "../internal"

/**
 * An on/off option which can follow a global default: the value is true or false if it is set on the component, null
 * if it follows the default. The switch always shows what is drawn. While the option follows the default, the label
 * says so; the reset button makes it follow the default again.
 */
export class DefaultableSwitchProperty extends EditableProperty<boolean | null> {
	protected label: string
	protected checkBox: HTMLInputElement
	protected labelNote: HTMLSpanElement
	protected resetButton: HTMLButtonElement

	/**
	 * @param resolveDefault whether the option is on while it follows the default, see isDefaultOption
	 */
	public constructor(
		label: string,
		initialValue: boolean | null,
		private readonly resolveDefault: () => boolean,
		tooltip = "",
		id = ""
	) {
		super(initialValue, tooltip, id)
		this.label = label
	}

	/** Whether the option is drawn */
	public get effective(): boolean {
		return this.value ?? this.resolveDefault()
	}

	public eq(first: boolean | null, second: boolean | null): boolean {
		return first === second
	}

	public buildHTML(): HTMLElement {
		const row = this.getRow()
		const col = document.createElement("div")
		col.classList.add("col-12", "input-group", "my-0")

		const labelElement = document.createElement("label")
		labelElement.classList.add("input-group-text", "flex-grow-1")
		labelElement.innerHTML = this.label
		this.labelNote = document.createElement("span")
		this.labelNote.classList.add("text-body-secondary", "ms-1")
		this.labelNote.textContent = "(default)"
		labelElement.appendChild(this.labelNote)
		col.appendChild(labelElement)

		const checkBoxContainer = document.createElement("div")
		checkBoxContainer.classList.add("input-group-text", "form-switch")
		this.checkBox = document.createElement("input")
		this.checkBox.classList.add("form-check-input", "m-0")
		this.checkBox.type = "checkbox"
		this.checkBox.setAttribute("role", "switch")
		this.checkBox.addEventListener("change", () => {
			this.switchTo(this.checkBox.checked)
			currentEditor.history.commit()
		})
		checkBoxContainer.appendChild(this.checkBox)
		col.appendChild(checkBoxContainer)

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

	/** Sets the option on the component */
	protected switchTo(on: boolean) {
		this.updateValue(on, true)
	}

	/** Makes the option follow the default again */
	protected reset() {
		this.updateValue(null, true)
	}

	protected disable(disabled = true): void {
		this.checkBox.disabled = disabled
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

	/** Whether the switch is half-way: the selected components are drawn differently */
	protected get mixed(): boolean {
		return false
	}

	/** Also call it when the global defaults change: the switch shows what they mean */
	public updateHTML(): void {
		if (!this.checkBox) {
			return
		}
		this.checkBox.indeterminate = this.mixed
		this.checkBox.checked = !this.mixed && this.effective
		this.labelNote.hidden = !this.followsDefault
		this.resetButton.disabled = this.disabled || !this.isSetAnywhere
	}

	public getMultiEditVersion(properties: DefaultableSwitchProperty[]): DefaultableSwitchProperty {
		const result = new MultiDefaultableSwitchProperty(this.label, properties, this.tooltip, this.id)
		result.getHTMLElement()
		return result
	}
}

/**
 * The switch of several components. It is half-way only if they are drawn differently; clicking it then switches the
 * option on for all of them.
 */
class MultiDefaultableSwitchProperty extends DefaultableSwitchProperty {
	public constructor(
		label: string,
		private readonly members: DefaultableSwitchProperty[],
		tooltip: string,
		id: string
	) {
		super(label, null, () => members.every((member) => member.effective), tooltip, id)
	}

	public get effective(): boolean {
		return this.members.every((member) => member.effective)
	}

	protected get mixed(): boolean {
		return !this.members.every((member) => member.effective === this.members[0].effective)
	}

	protected get isSetAnywhere(): boolean {
		return this.members.some((member) => member.value !== null)
	}

	protected get followsDefault(): boolean {
		return this.members.every((member) => member.value === null)
	}

	protected switchTo(on: boolean) {
		for (const member of this.members) {
			member.updateValue(on, true)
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
