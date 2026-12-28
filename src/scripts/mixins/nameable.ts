import {
	AbstractConstructor,
	CircuitComponent,
	PropertyCategories,
	GroupComponent,
	SectionHeaderProperty,
	ComponentSaveObject,
	TextProperty,
	MainController,
	ExportController,
} from "../internal"

/**
 * names cannot contain punctuation, parentheses and some other symbols
 */
const invalidNameRegEx = /[\t\r\n\v.,:;()-]/

/**
 * The names of the components on the canvas, also of the ones in groups
 *
 * @param except leave out the name of this component
 */
export function namesInUse(except?: CircuitComponent): Set<string> {
	const names = new Set<string>()
	const collect = (components: CircuitComponent[]) => {
		for (const component of components) {
			if (component instanceof GroupComponent) {
				collect(component.groupedComponents)
			} else if (component != except && "name" in component) {
				const name = (component.name as TextProperty).value
				if (name) {
					names.add(name)
				}
			}
		}
	}
	collect(MainController.instance.circuitComponents)
	return names
}

export function Nameable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class Nameable extends Base {
		/**
		 * What will be used as the reference name in the tikz code (e.g. "\node[] (name) at (0,0){};"").
		 * Not used for all components, e.g. wire
		 */
		public name: TextProperty

		constructor(...args: any[]) {
			super(...args)
			const validator = (text: string) => {
				if (text === "") {
					// no name is always valid
					return ""
				}
				if (text.match(invalidNameRegEx)) {
					// check if characters are valid
					return "Contains forbidden characters!"
				}
				return namesInUse(this).has(text) ? "Name is already taken!" : ""
			}
			this.name = new TextProperty("Name", "", "", validator, "info:name", true)
			this.properties.add(
				PropertyCategories.info,
				new SectionHeaderProperty("TikZ name", undefined, "info:nameHeader")
			)
			this.properties.add(PropertyCategories.info, this.name)
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as ComponentSaveObject & { name?: string }

			if (this.name.value && this.name.value != "") {
				data.name = this.name.value
			}

			return data
		}

		protected applyJson(saveObject: ComponentSaveObject & { name?: string }): void {
			super.applyJson(saveObject)
			if (saveObject.name) {
				this.name.updateValue(saveObject.name, true)
			}
		}

		protected buildTikzName(ensureID = true): string {
			let id = this.name.value
			if (!id && ensureID) {
				id = ExportController.instance.createExportID("N")
			}
			return id
		}
	}
	return Nameable
}
