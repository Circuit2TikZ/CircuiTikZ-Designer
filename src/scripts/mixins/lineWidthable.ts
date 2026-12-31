import * as SVG from "@svgdotjs/svg.js"
import { DEFAULT_LINE_WIDTH } from "../ctikz/nodeDrawing"
import {
	AbstractConstructor,
	CircuitComponent,
	ComponentSaveObject,
	PropertyCategories,
	SectionHeaderProperty,
	SliderProperty,
} from "../internal"

/**
 * Adds TikZ's `line width` of the whole component: of the node, or of the `\draw` of a path component, so its leads,
 * poles and arrows have it, too. CircuiTikZ's thicknesses are relative to it. How thick only the symbol is, is
 * `<class>/thickness`, see SymbolOptionProperties.
 */
export function LineWidthable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class LineWidthable extends Base {
		private lineWidthProperty: SliderProperty

		constructor(...args: any[]) {
			super(...args)
			if (!this.properties.has(PropertyCategories.stroke)) {
				this.properties.add(
					PropertyCategories.stroke,
					new SectionHeaderProperty("Stroke", undefined, "symbolcolor:stroke_header")
				)
			}
			this.lineWidthProperty = new SliderProperty(
				"Line width",
				0.1,
				5,
				0.1,
				new SVG.Number(DEFAULT_LINE_WIDTH, "pt"),
				// from about 22 pt, LaTeX can't draw some switches
				{ min: 0.1, max: 20 },
				"The width of all lines of the component",
				"symbolcolor:width"
			)
			this.lineWidthProperty.addChangeListener(() => this.update())
			this.properties.add(PropertyCategories.stroke, this.lineWidthProperty)
		}

		/** `line width` of the component in pt */
		protected get lineWidth(): number {
			return this.lineWidthProperty.value.convertToUnit("pt").value
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as ComponentSaveObject & { lineWidth?: string }
			if (this.lineWidth !== DEFAULT_LINE_WIDTH) {
				data.lineWidth = this.lineWidthProperty.value.toString()
			}
			return data
		}

		protected applyJson(saveObject: ComponentSaveObject & { lineWidth?: string }): void {
			super.applyJson(saveObject)
			if (saveObject.lineWidth) {
				this.lineWidthProperty.value = new SVG.Number(saveObject.lineWidth)
			}
		}

		protected buildTikzCommand(command: { options: string[] }): void {
			super.buildTikzCommand(command)
			if (this.lineWidth !== DEFAULT_LINE_WIDTH) {
				command.options.push(`line width=${this.lineWidth}pt`)
			}
		}
	}
	return LineWidthable
}
