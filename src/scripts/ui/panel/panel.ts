import type { App } from "../../commands/app"
import type { ComponentId } from "../../model/component"
import { type AnyComponent, titleOf } from "../../model/kinds/components"
import type { Change } from "../../state/changes"
import type { Tooltips } from "../tooltips"
import { ComponentProperties } from "./componentProperties"
import type { EditableProperty } from "./inputs/editableProperty"
import { PropertiesCollection, PropertyCategories } from "./propertiesCollection"
import { createSelectionButtons } from "./selectionButtons"

/** Shows the properties of what is selected, or the settings of the view if nothing is */
export class Panel {
	private readonly viewProperties = document.getElementById("view-properties") as HTMLDivElement
	private readonly propertiesEntries = document.getElementById("propertiesEntries") as HTMLDivElement
	private readonly propertiesTitle = document.getElementById("propertiesTitle")

	/** Only of components that were selected once */
	private readonly components = new Map<ComponentId, ComponentProperties>()
	private multies: EditableProperty<any>[] = []

	constructor(
		private readonly app: App,
		private readonly tooltips: Tooltips
	) {
		const { document, selection, history } = app.editor
		document.subscribe((changes) => this.follow(changes))
		selection.subscribe(() => this.update())
		history.subscribe((event) => {
			if (event !== "step") this.update()
		})
		this.update()
	}

	private follow(changes: readonly Change[]) {
		const { document } = this.app.editor
		const hasNewSettings = changes.some(({ type }) => type === "setting")
		const updated = new Set(changes.filter((change) => change.type === "update").map(({ id }) => id))
		for (const [id, properties] of this.components) {
			if (!document.has(id)) {
				this.components.delete(id)
			} else if (hasNewSettings || updated.has(id)) {
				properties.show(document.get(id) as AnyComponent, hasNewSettings)
			}
		}
	}

	private propertiesOf(component: AnyComponent): PropertiesCollection {
		let properties = this.components.get(component.id)
		if (!properties) {
			properties = new ComponentProperties(this.app, component)
			this.components.set(component.id, properties)
		}
		return properties.properties
	}

	private update() {
		const { document, selection } = this.app.editor
		const components = selection.ids.map((id) => document.get(id) as AnyComponent)
		this.clearForm()

		if (components.length > 1) {
			this.setMultiForm(components)
		} else if (components.length === 1) {
			this.setForm(components[0])
		} else {
			this.viewProperties.classList.remove("d-none")
			this.propertiesTitle.innerText = "General settings"
		}

		this.tooltips.update()
	}

	private setMultiForm(components: AnyComponent[]) {
		this.propertiesEntries.classList.remove("d-none")
		this.propertiesTitle.innerText = "Selection"
		this.propertiesEntries.append(...createSelectionButtons(this.app.editor))

		const overlappingProperties: PropertiesCollection = new PropertiesCollection()
		this.multies = []

		// repeat overlap detection for all possible categories
		for (const element in PropertyCategories) {
			if (!isNaN(Number(element))) {
				continue
			}
			//@ts-ignore
			let category: PropertyCategories = PropertyCategories[element]
			const categoryMap: Map<string, EditableProperty<any>[]> = new Map()

			// in each category, loop over all components
			for (const component of components) {
				const properties = this.propertiesOf(component).get(category)
				if (properties == undefined) {
					continue
				}
				// keep track of all properties of a given id
				for (const property of properties) {
					if (property.id == "") {
						//skip empty ids
						continue
					}
					if (categoryMap.has(property.id)) {
						categoryMap.get(property.id).push(property)
					} else {
						categoryMap.set(property.id, [property])
					}
				}
			}
			const relevantProperties: EditableProperty<any>[] = []
			// remove all properties, which are not present in every component, otherwise add properties
			for (const id of categoryMap.keys()) {
				const properties = categoryMap.get(id)
				if (properties.length < components.length) {
					categoryMap.set(id, [])
				} else {
					// get the multi edit version and save for housekeeping
					const multi = properties[0].getMultiEditVersion(properties)

					multi.onFinish = () => this.app.editor.history.commit()
					this.multies.push(multi)

					relevantProperties.push(multi)
				}
			}
			overlappingProperties.set(category, relevantProperties)
		}
		this.propertiesEntries.append(...overlappingProperties.sorted().map((property) => property.getHTMLElement()))
	}

	private setForm(component: AnyComponent) {
		this.propertiesEntries.classList.remove("d-none")
		this.propertiesTitle.innerText = titleOf(component)
		const properties = this.propertiesOf(component).sorted()
		this.propertiesEntries.append(...properties.map((property) => property.getHTMLElement()))
	}

	private clearForm() {
		for (const element of this.multies) {
			element.remove()
		}
		this.multies = []
		this.viewProperties.classList.add("d-none")
		this.propertiesEntries.classList.add("d-none")
		this.propertiesEntries.replaceChildren()
	}
}
