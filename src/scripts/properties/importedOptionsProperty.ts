import { currentEditor, EditableProperty } from "../internal"
import type { SavedOptions } from "../save/legacyOptions"

/** Options which a component has but the panel doesn't offer. They can only be removed, hidden if there are none. */
export class ImportedOptionsProperty extends EditableProperty<SavedOptions> {
	private list: HTMLElement
	private _drawn = true

	public constructor(
		private readonly label: string,
		tooltip = "",
		id = ""
	) {
		super({}, tooltip, id)
	}

	/** Whether the drawing knows the options */
	public get drawn(): boolean {
		return this._drawn
	}
	public set drawn(drawn: boolean) {
		this._drawn = drawn
		this.updateHTML()
	}

	public eq(first: SavedOptions, second: SavedOptions): boolean {
		return JSON.stringify(first) === JSON.stringify(second)
	}

	public removeOption(key: string) {
		const { [key]: _, ...rest } = this.value
		this.updateValue(rest, true)
	}

	protected buildHTML(): HTMLElement {
		const row = document.createElement("div")
		row.classList.add("mx-0", "my-2", "p-2", "border", "border-info-subtle", "bg-info-subtle", "rounded")
		row.classList.add("text-info-emphasis")
		const label = document.createElement("div")
		label.textContent = this.label
		this.list = document.createElement("div")
		row.append(label, this.list)
		this.element = row
		this.updateHTML()
		return row
	}

	/** The options as they are shown: the key and its value, or its values for several components */
	protected get rows(): [key: string, text: string][] {
		return Object.entries(this.value).map(([key, value]) => [key, value === true ? key : `${key}=${value}`])
	}

	public updateHTML(): void {
		if (!this.element || !this.list) {
			return
		}
		const rows = this.rows
		this.element.classList.toggle("d-none", rows.length === 0)
		this.list.replaceChildren(
			...rows.map(([key, text]) => {
				const row = document.createElement("div")
				row.classList.add("d-flex", "align-items-center", "mt-1")
				const name = document.createElement("span")
				name.classList.add("flex-grow-1", "text-break")
				name.textContent = text + (this.drawn ? "" : " (not drawn)")
				const button = document.createElement("button")
				button.type = "button"
				button.classList.add("btn-close", "ms-2", "flex-shrink-0")
				button.title = "Remove this option"
				button.setAttribute("aria-label", `Remove ${text}`)
				button.disabled = !!this.disabled
				button.addEventListener("click", () => {
					this.removeOption(key)
					currentEditor.history.commit()
				})
				row.append(name, button)
				return row
			})
		)
	}

	protected disable(): void {
		this.updateHTML()
	}

	public getMultiEditVersion(properties: ImportedOptionsProperty[]): ImportedOptionsProperty {
		const result = new MultiImportedOptionsProperty(this.label, properties, this.tooltip, this.id)
		result.getHTMLElement()
		return result
	}
}

/** The options of several components. Removing one removes it from all of them. */
class MultiImportedOptionsProperty extends ImportedOptionsProperty {
	public constructor(
		label: string,
		private readonly members: ImportedOptionsProperty[],
		tooltip: string,
		id: string
	) {
		super(label, tooltip, id)
	}

	public get drawn(): boolean {
		return this.members.every((member) => member.drawn)
	}

	protected get rows(): [key: string, text: string][] {
		const texts = new Map<string, Set<string>>()
		for (const [key, value] of this.members.flatMap((member) => Object.entries(member.value))) {
			texts.set(key, (texts.get(key) ?? new Set()).add(String(value)))
		}
		return [...texts].map(([key, values]) => {
			const [first] = values
			return [
				key,
				values.size > 1 ? `${key} (different values)`
				: first === "true" ? key
				: `${key}=${first}`,
			]
		})
	}

	public removeOption(key: string) {
		for (const member of this.members) {
			member.removeOption(key)
		}
		this.updateHTML()
	}
}
