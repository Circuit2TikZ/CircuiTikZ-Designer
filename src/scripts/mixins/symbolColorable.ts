import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	CircuitComponent,
	ColorProperty,
	ComponentSaveObject,
	PropertyCategories,
	SectionHeaderProperty,
	SliderProperty,
} from "../internal"

export type SymbolColorInfo = {
	color?: string | "default"
}

/** CircuiTikZ's/pgf's default line width (`\pgflinewidth`), in pt */
export const defaultSymbolLineWidth = 0.4

/**
 * Adds a draw (outline) color, an optional fill color and a line width to symbol-based components (path and
 * node symbols such as resistors, sources or ground symbols).
 *
 * Unlike {@link Fillable}/{@link Strokable}, the color does not touch the rendered element directly, since the
 * drawing has parts with different colors. It uses CSS variables instead (root defaults in styles.scss), which
 * `updateSymbolColors` sets on the component's visualization: `--stroke-color` for the drawing and
 * `--fill-color` for the fillable parts. A default color removes the variable, so the root default applies.
 * The line width, in contrast, is part of the generated drawing itself (passed to drawNode/drawPathSymbol as
 * CircuiTikZ's `\pgflinewidth`), since it changes the geometry, not just the color.
 */
export function SymbolColorable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class SymbolColorable extends Base {
		protected drawColorInfo: SymbolColorInfo
		protected fillColorInfo: SymbolColorInfo
		protected strokeWidthInfo: SVG.Number

		protected drawColorProperty: ColorProperty
		protected fillColorProperty: ColorProperty
		protected strokeWidthProperty: SliderProperty
		private fillColorEnabled = false

		constructor(...args: any[]) {
			super(...args)
			this.drawColorInfo = { color: "default" }
			this.fillColorInfo = { color: "default" }
			this.strokeWidthInfo = new SVG.Number(defaultSymbolLineWidth, "pt")

			this.properties.add(
				PropertyCategories.stroke,
				new SectionHeaderProperty("Stroke", undefined, "symbolcolor:stroke_header")
			)
			this.drawColorProperty = new ColorProperty("Color", null, undefined, undefined, "symbolcolor:draw")
			this.drawColorProperty.addChangeListener((ev) => {
				this.drawColorInfo.color = ev.value == null ? "default" : ev.value.toRgb()
				this.updateTheme()
			})
			this.properties.add(PropertyCategories.stroke, this.drawColorProperty)
			this.strokeWidthProperty = new SliderProperty(
				"Width",
				0.1,
				5,
				0.1,
				this.strokeWidthInfo,
				undefined,
				undefined,
				"symbolcolor:width"
			)
			this.strokeWidthProperty.addChangeListener((ev) => {
				this.strokeWidthInfo = ev.value
				this.update()
				this.onSymbolLineWidthChanged()
			})
			this.properties.add(PropertyCategories.stroke, this.strokeWidthProperty)

			// created eagerly so applyJson can restore it even for older/other instances, but only added to the
			// properties panel via enableFillColor() for symbols whose shape actually supports being filled
			this.fillColorProperty = new ColorProperty("Color", null, undefined, undefined, "symbolcolor:fill")
			this.fillColorProperty.addChangeListener((ev) => {
				this.fillColorInfo.color = ev.value == null ? "default" : ev.value.toRgb()
				this.updateTheme()
			})
		}

		/**
		 * Call this from a concrete component's constructor once it knows its referenced symbol supports a
		 * fill (`ComponentSymbol.fillable`), to show the fill color property and include it in save/export.
		 */
		protected enableFillColor() {
			this.fillColorEnabled = true
			this.properties.add(
				PropertyCategories.fill,
				new SectionHeaderProperty("Fill", undefined, "symbolcolor:fill_header")
			)
			this.properties.add(PropertyCategories.fill, this.fillColorProperty)
		}

		/** The fill color as a CSS color, null if the component has none. */
		protected get symbolFillColor(): string | null {
			return this.fillColorEnabled && this.fillColorInfo.color !== "default" ? this.fillColorInfo.color : null
		}

		/** The line width (`\pgflinewidth`, in pt) to draw this symbol's own strokes with. */
		protected get symbolLineWidth(): number {
			return this.strokeWidthInfo.convertToUnit("pt").value
		}

		/**
		 * Called after the line width changes and update() redrew the symbol with it. A plain update() doesn't
		 * redraw other elements which depend on the line width but aren't recreated by it, e.g. a path
		 * component's poles (see BipoleComponent.updatePoles) — override this to also refresh those.
		 */
		protected onSymbolLineWidthChanged(): void {}

		/**
		 * Applies drawColorInfo/fillColorInfo to componentVisualization. Call this from updateTheme() and
		 * after construction, once componentVisualization exists.
		 */
		protected updateSymbolColors() {
			const drawColor = this.drawColorInfo.color === "default" ? null : this.drawColorInfo.color
			const fillColor = this.symbolFillColor

			setColorVariable(this.componentVisualization, "--stroke-color", drawColor)
			setColorVariable(this.componentVisualization, "--fill-color", fillColor)

			// CircuiTikZ draws the poles of a path with the path's color, and fills open poles with its fill color
			// instead of the background, if one is set
			for (const element of this.coloredElements()) {
				setColorVariable(element, "--stroke-color", drawColor)
				setColorVariable(element, "--background-color", fillColor)
			}
		}

		/**
		 * Other elements which follow the colors of the component, e.g. the poles of a path, see updateSymbolColors.
		 */
		protected coloredElements(): SVG.Element[] {
			return []
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as ComponentSaveObject & {
				drawColor?: string
				fillColor?: string
				lineWidth?: string
			}
			if (this.drawColorInfo.color !== "default") {
				data.drawColor = this.drawColorInfo.color
			}
			if (this.fillColorEnabled && this.fillColorInfo.color !== "default") {
				data.fillColor = this.fillColorInfo.color
			}
			if (!this.strokeWidthInfo.eq(new SVG.Number(defaultSymbolLineWidth, "pt"))) {
				data.lineWidth = this.strokeWidthInfo.toString()
			}
			return data
		}

		protected applyJson(
			saveObject: ComponentSaveObject & { drawColor?: string; fillColor?: string; lineWidth?: string }
		): void {
			super.applyJson(saveObject)
			if (saveObject.drawColor) {
				this.drawColorInfo.color = saveObject.drawColor
				this.drawColorProperty.value = new SVG.Color(saveObject.drawColor)
			}
			if (saveObject.fillColor) {
				this.fillColorInfo.color = saveObject.fillColor
				this.fillColorProperty.value = new SVG.Color(saveObject.fillColor)
			}
			if (saveObject.lineWidth) {
				this.strokeWidthInfo = new SVG.Number(saveObject.lineWidth)
				this.strokeWidthProperty.value = this.strokeWidthInfo
			}
		}

		/**
		 * The tikz options for this component's draw/fill color, e.g. `["draw=red"]`.
		 *
		 * Callers must add these to the options of the symbol itself (e.g. a path component's `to[...]`
		 * bracket), not to an enclosing `\draw`/`\path` command's own options, since for a path component
		 * the latter would also color the straight wire leads connecting to the symbol.
		 *
		 * @param strokeKey the key used for the outline color. A plain node's own options (e.g.
		 *   `\node[draw=red]`) take the standard tikz `draw` key, but inside a bipole's `to[...]` options
		 *   `draw` is consumed internally by circuitikz and has no visible effect there — `color` is the
		 *   key that actually colors just the bipole's own symbol in that scope. Defaults to `"draw"`.
		 */
		protected symbolColorTikzOptions(strokeKey: "draw" | "color" = "draw"): string[] {
			const options: string[] = []
			if (this.drawColorInfo.color !== "default") {
				options.push(strokeKey + "=" + new SVG.Color(this.drawColorInfo.color).toTikzString())
			}
			if (this.fillColorEnabled && this.fillColorInfo.color !== "default") {
				options.push("fill=" + new SVG.Color(this.fillColorInfo.color).toTikzString())
			}
			if (this.symbolLineWidth !== defaultSymbolLineWidth) {
				options.push("line width=" + this.symbolLineWidth + "pt")
			}
			return options
		}
	}
	return SymbolColorable
}

/**
 * Sets a color variable of an element, or removes it for null, so the default from styles.scss applies.
 */
function setColorVariable(element: SVG.Element, variable: string, color: string | null) {
	if (color === null) {
		element.node.style.removeProperty(variable)
	} else {
		element.node.style.setProperty(variable, color)
	}
}
