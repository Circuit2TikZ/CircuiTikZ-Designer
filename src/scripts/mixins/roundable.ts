import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	CircuitComponent,
	ComponentSaveObject,
	MAX_LENGTH,
	PropertyCategories,
	SliderProperty,
} from "../internal"
import { roundTikz } from "../utils/selectionHelper"

export type RoundableSaveObject = ComponentSaveObject & {
	/** a string in files, where it is converted to JSON */
	roundedCorners?: SVG.Number | string
}

/**
 * adds TikZ's "rounded corners" option, one value for all corners of a component. The component has to apply it to its
 * visualization in update() itself.
 * Has to be applied on top of Strokable, such that the property is listed at the end of the stroke section. It is
 * independent of the stroke though, since the fill is rounded as well.
 */
export function Roundable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class Roundable extends Base {
		protected roundedCornersProperty: SliderProperty

		constructor(...args: any[]) {
			super(...args)

			this.roundedCornersProperty = new SliderProperty(
				"Rounded corners",
				0,
				50,
				0.5,
				new SVG.Number(0, "pt"),
				{ min: 0, max: MAX_LENGTH },
				undefined,
				"corners:rounded"
			)
			this.roundedCornersProperty.addChangeListener((ev) => {
				this.update()
			})
			this.properties.add(PropertyCategories.stroke, this.roundedCornersProperty)
		}

		/** the TikZ inset in px, 0 for sharp corners */
		protected get roundedCornersPx(): number {
			return this.roundedCornersProperty.value.convertToUnit("px").value
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as RoundableSaveObject
			if (this.roundedCornersProperty.value.value > 0) {
				data.roundedCorners = this.roundedCornersProperty.value
			}
			return data
		}

		protected applyJson(saveObject: RoundableSaveObject): void {
			super.applyJson(saveObject)
			const saved = saveObject.roundedCorners
			if (!saved) {
				this.roundedCornersProperty.value = new SVG.Number(0, "pt")
			} else if (typeof saved == "string") {
				this.roundedCornersProperty.value = new SVG.Number(saved)
			} else {
				this.roundedCornersProperty.value = new SVG.Number(saved.value, saved.unit)
			}
		}

		protected buildTikzCommand(command: { options: string[] }): void {
			super.buildTikzCommand(command)
			const inset = new SVG.Number(this.roundedCornersPx, "px").convertToUnit("pt").value
			if (inset > 0) {
				command.options.push("rounded corners=" + roundTikz(inset) + "pt")
			}
		}
	}
	return Roundable
}
