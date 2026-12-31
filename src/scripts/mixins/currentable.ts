import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	BipoleComponent,
	defaultStroke,
	generateLabelRender,
	MathJaxProperty,
	BipoleSaveObject,
	PropertyCategories,
	SectionHeaderProperty,
	DefaultableSliderProperty,
	CircuitikzTo,
	labelMetrics,
	BooleanProperty,
	tikzMath,
} from "../internal"
import { currentDefaults, drawCurrent } from "../ctikz/annotations"
import { labelFont, moveLabel, renderAnnotation } from "../utils/symbolDrawing"

export type CurrentLabel = {
	label: string
	dist?: number
	start?: boolean
	below?: boolean
	backwards?: boolean
}

export function Currentable<TBase extends AbstractConstructor<BipoleComponent>>(Base: TBase) {
	abstract class Currentable extends Base {
		protected currentLabel: MathJaxProperty
		protected currentLabelRendering: SVG.Element
		protected currentArrowRendering: SVG.Element
		protected currentRendering: SVG.Element

		/** null: it follows the global default */
		protected currentDistance: DefaultableSliderProperty
		protected currentPosition: BooleanProperty
		protected currentDirection: BooleanProperty
		protected currentLabelPosition: BooleanProperty

		constructor(...args: any[]) {
			super(...args)
			this.properties.add(
				PropertyCategories.current,
				new SectionHeaderProperty("Current label", undefined, "current:header")
			)

			this.currentLabel = new MathJaxProperty(undefined, undefined, "current:label")
			this.currentLabel.addChangeListener((ev) => this.generateCurrentRender())
			this.properties.add(PropertyCategories.current, this.currentLabel)

			this.currentDirection = new BooleanProperty("Backwards", false, undefined, undefined, "current:backwards")
			this.currentDirection.addChangeListener((ev) => {
				this.updateCurrentRender()
			})
			this.properties.add(PropertyCategories.current, this.currentDirection)

			this.currentLabelPosition = new BooleanProperty("Label below", false, undefined, undefined, "current:below")
			this.currentLabelPosition.addChangeListener((ev) => {
				this.updateCurrentRender()
			})
			this.properties.add(PropertyCategories.current, this.currentLabelPosition)

			this.currentPosition = new BooleanProperty("At start", false, undefined, undefined, "current:start")
			this.currentPosition.addChangeListener((ev) => this.updateCurrentRender())
			this.properties.add(PropertyCategories.current, this.currentPosition)

			this.currentDistance = new DefaultableSliderProperty(
				"Distance",
				0,
				1,
				0.1,
				null,
				() => this.placedPath()?.setting("current/distance") ?? 0.5,
				{ min: 0, max: 1 },
				"How far along the line the current arrow is.",
				"current:distance"
			)
			this.currentDistance.addChangeListener((ev) => this.updateCurrentRender())
			this.properties.add(PropertyCategories.current, this.currentDistance)
		}

		public redrawText(): void {
			if (this.currentLabelRendering) {
				this.generateCurrentRender()
			}
			super.redrawText()
		}

		protected generateCurrentRender(): void {
			this.currentLabelRendering = generateLabelRender(this.currentLabelRendering, this.currentLabel)
			this.currentLabelRendering.fill(defaultStroke)

			// the group of the previous rendering, its label was already removed
			this.currentRendering?.remove()
			this.currentRendering = new SVG.G()
			this.currentRendering.add(this.currentLabelRendering)
			this.visualization.add(this.currentRendering)
			this.update()
			this.updateTheme()
		}

		protected updateCurrentRender(): void {
			this.currentArrowRendering?.remove()
			this.currentArrowRendering = null
			const path = this.placedPath()
			// what "default" means may have changed
			this.currentDistance.updateHTML()
			if (this.currentLabel.value == "" || !this.currentLabelRendering || !path) {
				return
			}
			const current = drawCurrent(
				path,
				{
					backward: this.currentDirection.value ?? undefined,
					before: this.currentPosition.value ?? undefined,
					below: this.currentLabelPosition.value,
					distance: this.currentDistance.value ?? undefined,
				},
				this.voltageIsBackward(path),
				labelMetrics(this.currentLabelRendering),
				labelFont()
			)
			this.currentArrowRendering = renderAnnotation(current, this.referencePoints[0])
			this.currentRendering.add(this.currentArrowRendering)
			moveLabel(this.currentLabelRendering, current.label, this.referencePoints[0])
		}

		public toJson(): BipoleSaveObject {
			const data = super.toJson() as BipoleSaveObject & { current?: CurrentLabel }

			if (this.currentLabel.value != "") {
				const currentLabel: CurrentLabel = { label: this.currentLabel.value }
				// a missing distance follows the global default
				currentLabel.dist = this.currentDistance.value ?? undefined
				currentLabel.backwards = this.currentDirection.value != null ? this.currentDirection.value : undefined
				currentLabel.start = this.currentPosition.value != null ? this.currentPosition.value : undefined
				currentLabel.below = this.currentLabelPosition.value ? true : undefined
				data.current = currentLabel
			}

			return data
		}

		protected applyJson(saveObject: BipoleSaveObject & { current?: CurrentLabel }): void {
			super.applyJson(saveObject)

			if (saveObject.current) {
				this.currentLabel.value = saveObject.current.label
				this.currentDistance.value = saveObject.current.dist ?? null
				this.currentDirection.value =
					saveObject.current.backwards != undefined ? saveObject.current.backwards : null
				this.currentPosition.value = saveObject.current.start != undefined ? saveObject.current.start : null
				if (saveObject.current.below) {
					this.currentLabelPosition.value = true
				}
				this.generateCurrentRender()
			}
		}

		protected updateAnnotations(): void {
			super.updateAnnotations()
			this.updateCurrentRender()
		}

		protected buildTikzAnnotations(to: CircuitikzTo): void {
			super.buildTikzAnnotations(to)
			if (this.currentLabel.value != "") {
				const options = to.options

				const path = this.placedPath()
				const defaults = path ? currentDefaults(path, this.voltageIsBackward(path)) : null
				const backward = this.currentDirection.value ?? defaults?.backward ?? false
				const before = this.currentPosition.value ?? defaults?.before ?? false
				const below = this.currentLabelPosition.value

				// the default direction and position of the arrow, and the default side of the label, are left out
				const side = below ? "_" : "^"
				const direction = backward ? "<" : ">"
				let currentString = "i"
				if (before != (defaults?.before ?? false) || backward != (defaults?.backward ?? false)) {
					currentString += before ? direction + side : side + direction
				} else if (below != (defaults?.below ?? false)) {
					currentString += side
				}

				currentString += "=" + tikzMath(this.currentLabel.value)
				options.push(currentString)

				// written even if it is CircuiTikZ's: the global default may differ
				if (this.currentDistance.value !== null) {
					options.push("current/distance=" + this.currentDistance.value.toString())
				}
			}
		}
	}
	return Currentable
}
