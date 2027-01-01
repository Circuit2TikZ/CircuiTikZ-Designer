import { currentEditor, EditableProperty } from "../internal"
import { toHex, toXcolor } from "../ctikz/color"

/**
 * A color which can follow a global default, e.g. of the segments of a display: the value is null while it follows the
 * default. It is an xcolor expression, so that an imported one like `red!50` is exported as it was. The field shows the
 * color that is drawn, and the reset button makes it follow the default again.
 */
export class DefaultableColorProperty extends EditableProperty<string | null> {
	protected colorInput: HTMLInputElement
	protected resetButton: HTMLButtonElement

	/** @param resolveDefault the color while it follows the default, e.g. from the global defaults */
	public constructor(
		protected readonly label: string,
		initialValue: string | null,
		private readonly resolveDefault: () => string,
		tooltip = "",
		id = ""
	) {
		super(initialValue, tooltip, id)
	}

	/** The color that is drawn */
	public get effective(): string {
		return this.value ?? this.resolveDefault()
	}

	public eq(first: string | null, second: string | null): boolean {
		return first === second
	}

	public buildHTML(): HTMLElement {
		const row = this.getRow()
		const col = document.createElement("div")
		col.classList.add("col-12", "my-0", "input-group", "flex-nowrap")

		const labelElement = document.createElement("label")
		labelElement.classList.add("input-group-text", "fs-6")
		labelElement.textContent = this.label
		col.appendChild(labelElement)

		this.colorInput = document.createElement("input")
		this.colorInput.classList.add("form-control", "form-control-color", "flex-grow-1")
		this.colorInput.type = "color"
		this.colorInput.addEventListener("input", () => {
			this.setTo(toXcolor(this.colorInput.value))
			this.updateHTML()
		})
		this.colorInput.addEventListener("change", () => currentEditor.history.commit())
		col.appendChild(this.colorInput)

		this.resetButton = document.createElement("button")
		this.resetButton.type = "button"
		this.resetButton.classList.add("btn", "btn-outline-secondary", "material-symbols-outlined", "px-2")
		this.resetButton.textContent = "restart_alt"
		this.resetButton.title = "Use the global default"
		this.resetButton.setAttribute("aria-label", "Use the global default")
		this.resetButton.addEventListener("click", () => {
			this.setTo(null)
			this.updateHTML()
			currentEditor.history.commit()
		})
		col.appendChild(this.resetButton)

		row.appendChild(col)
		this.updateHTML()
		return row
	}

	/** Sets the color on the component, null to follow the default */
	protected setTo(value: string | null) {
		this.updateValue(value)
	}

	protected disable(disabled = true): void {
		this.colorInput.disabled = disabled
		this.resetButton.disabled = disabled || !this.isSetAnywhere
	}

	/** Whether the reset button has something to do */
	protected get isSetAnywhere(): boolean {
		return this.value !== null
	}

	/** Also call it when the global defaults change: the field shows what they mean */
	public updateHTML(): void {
		if (!this.colorInput) {
			return
		}
		this.colorInput.value = toHex(this.effective) ?? "#000000"
		this.colorInput.title = this.isSetAnywhere ? "" : "Follows the global default"
		this.resetButton.disabled = this.disabled || !this.isSetAnywhere
	}

	public getMultiEditVersion(properties: DefaultableColorProperty[]): DefaultableColorProperty {
		const result = new MultiDefaultableColorProperty(this, properties)
		result.getHTMLElement()
		return result
	}
}

/** The color of several components: the field shows the one of the first */
class MultiDefaultableColorProperty extends DefaultableColorProperty {
	public constructor(
		first: DefaultableColorProperty,
		private readonly members: DefaultableColorProperty[]
	) {
		super(first["label"], null, () => members[0].effective, first["tooltip"], first.id)
	}

	public get effective(): string {
		return this.members[0].effective
	}

	protected get isSetAnywhere(): boolean {
		return this.members.some((member) => member.value !== null)
	}

	protected setTo(value: string | null) {
		for (const member of this.members) {
			member.updateValue(value, true)
		}
	}
}
