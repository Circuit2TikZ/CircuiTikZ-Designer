import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	basicDirections,
	BooleanProperty,
	CanvasController,
	ChoiceEntry,
	ChoiceProperty,
	CircuitComponent,
	defaultFontSize,
	CircuitikzTo,
	ColorProperty,
	ComponentSaveObject,
	defaultBasicDirection,
	DirectionInfo,
	EnvironmentVariableController,
	MathJaxProperty,
	PathComponent,
	PathSaveObject,
	PropertyCategories,
	renderMathJax,
	SaveController,
	SectionHeaderProperty,
	SliderProperty,
	TikzNodeCommand,
} from "../internal"
import { type LabelOptions, placeLabel } from "../ctikz/annotations"
import { UNIT_PT } from "../ctikz/optstore"
import type { TextMetrics } from "../ctikz/runtime"
import { PX } from "../ctikz/svg"
import { roundTikz } from "../utils/selectionHelper"
import { labelFont, moveLabel } from "../utils/symbolDrawing"

/**
 * A type encompassing all information needed for the label
 */
export type Label = {
	value: string
	rendering?: SVG.Element
	distance?: SVG.Number
	color?: string | "default"
}

export type PositionedLabel = Label & {
	anchor?: string
	position?: string
	relativeToComponent?: boolean
}

export type PathLabel = Label & {
	otherSide?: boolean
}

export function PositionLabelable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class PositionLabelable extends Base {
		public anchorChoice: ChoiceProperty<DirectionInfo>
		public positionChoice: ChoiceProperty<DirectionInfo>

		protected mathJaxLabel: MathJaxProperty
		protected labelReferenceChoices: ChoiceEntry[] = [
			{ key: "canvas", name: "Canvas" },
			{ key: "component", name: "Component" },
		]
		protected labelReferenceProperty: ChoiceProperty<ChoiceEntry>
		protected labelRendering: SVG.Element
		protected labelDistance: SliderProperty
		protected labelColor: ColorProperty

		constructor(...args: any[]) {
			super(...args)
			//label section
			this.properties.add(PropertyCategories.label, new SectionHeaderProperty("Label", undefined, "label:header"))

			this.mathJaxLabel = new MathJaxProperty(undefined, undefined, "label:label")
			this.mathJaxLabel.addChangeListener((ev) => this.generateLabelRender())
			this.properties.add(PropertyCategories.label, this.mathJaxLabel)

			this.labelReferenceProperty = new ChoiceProperty(
				"Relative to",
				this.labelReferenceChoices,
				this.labelReferenceChoices[0],
				undefined,
				"label:relative"
			)
			this.labelReferenceProperty.addChangeListener((ev) => {
				this.updatePositionedLabel()
			})
			this.properties.add(PropertyCategories.label, this.labelReferenceProperty)

			this.anchorChoice = new ChoiceProperty(
				"Anchor",
				basicDirections,
				defaultBasicDirection,
				undefined,
				"label:anchor"
			)
			this.anchorChoice.addChangeListener((ev) => this.updatePositionedLabel())
			this.properties.add(PropertyCategories.label, this.anchorChoice)

			this.positionChoice = new ChoiceProperty(
				"Position",
				basicDirections,
				defaultBasicDirection,
				undefined,
				"label:position"
			)
			this.positionChoice.addChangeListener((ev) => this.updatePositionedLabel())
			this.properties.add(PropertyCategories.label, this.positionChoice)

			this.labelDistance = new SliderProperty(
				"Gap",
				-0.5,
				1,
				0.01,
				new SVG.Number(0.12, "cm"),
				undefined,
				undefined,
				"label:gap"
			)
			this.labelDistance.addChangeListener((ev) => this.updatePositionedLabel())
			this.properties.add(PropertyCategories.label, this.labelDistance)

			this.labelColor = new ColorProperty("Color", null, undefined, undefined, "label:color")
			this.labelColor.addChangeListener((ev) => {
				this.updateTheme()
				this.update()
			})
			this.properties.add(PropertyCategories.label, this.labelColor)
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as ComponentSaveObject & { label?: PositionedLabel }

			if (this.mathJaxLabel.value) {
				let labelWithoutRender: PositionedLabel = {
					value: this.mathJaxLabel.value,
					anchor: this.anchorChoice.value.key,
					position: this.positionChoice.value.key,
					relativeToComponent: this.labelReferenceProperty.value.key == "component" ? true : undefined,
					distance: this.labelDistance.value.value != 0.12 ? this.labelDistance.value : undefined,
					color: this.labelColor.value ? this.labelColor.value.toString() : undefined,
				}
				data.label = labelWithoutRender
			}

			return data
		}

		protected applyJson(saveObject: ComponentSaveObject & { label?: PositionedLabel }): void {
			super.applyJson(saveObject)

			if (saveObject.label) {
				if (saveObject.label.distance) {
					if (typeof saveObject.label.distance != "string") {
						// SVG.Number as object
						this.labelDistance.value = new SVG.Number(
							saveObject.label.distance.value,
							saveObject.label.distance.unit
						)
					} else {
						// SVG.Number as string
						this.labelDistance.value = new SVG.Number(saveObject.label.distance)
					}
				} else {
					this.labelDistance.value = new SVG.Number(0.12, "cm")
				}
				this.anchorChoice.value =
					saveObject.label.anchor ?
						basicDirections.find((item) => item.key == saveObject.label.anchor)
					:	defaultBasicDirection
				this.positionChoice.value =
					saveObject.label.position ?
						basicDirections.find((item) => item.key == saveObject.label.position)
					:	defaultBasicDirection
				if (SaveController.instance.currentlyLoadedSaveVersion != "") {
					this.labelReferenceProperty.value =
						saveObject.label.relativeToComponent ?
							this.labelReferenceChoices[1]
						:	this.labelReferenceChoices[0]
				} else {
					this.labelReferenceProperty.value = this.labelReferenceChoices[1]
				}
				this.mathJaxLabel.value = saveObject.label.value
				this.labelColor.value = saveObject.label.color ? new SVG.Color(saveObject.label.color) : null
				this.generateLabelRender()
			}
		}

		protected buildTikzNodeLabel(reference: string | SVG.Point): null | TikzNodeCommand {
			if (this.mathJaxLabel.value && reference) {
				let labelDist = this.labelDistance.value.convertToUnit("cm")

				if (!isNaN(this.anchorPos.direction.absSquared())) {
					labelDist = labelDist.minus(0.12)
				}

				let labelShift = this.anchorPos.direction.mul(-labelDist.value)
				let posShift = ""
				if (labelShift.x !== 0) {
					posShift += "xshift=" + roundTikz(labelShift.x) + "cm"
				}
				if (labelShift.y !== 0) {
					posShift += posShift == "" ? "" : ", "
					posShift += "yshift=" + roundTikz(-labelShift.y) + "cm"
				}
				posShift = posShift == "" ? "" : "[" + posShift + "]"

				let posStr: string
				if (typeof reference == "string") {
					posStr =
						this.positionChoice.value.key == defaultBasicDirection.key ?
							reference + ".text"
						:	reference + "." + this.labelPos.name
				} else {
					posStr = reference.toTikzString(true)
				}
				let latexStr = this.mathJaxLabel.value ? "$" + this.mathJaxLabel.value + "$" : ""
				latexStr =
					latexStr && this.labelColor.value ?
						"\\textcolor" + this.labelColor.value.toTikzString() + "{" + latexStr + "}"
					:	latexStr

				let labelCommand: TikzNodeCommand = {
					position: "(" + posShift + posStr + ")",
					options: ["anchor=" + this.anchorPos.name],
					additionalNodes: [],
					content: latexStr,
				}
				return labelCommand
			}
			return null
		}

		public redrawText(): void {
			if (this.labelRendering) {
				this.generateLabelRender()
			}
			super.redrawText()
		}

		/**
		 * Generate a label visualization via mathjax
		 */
		protected generateLabelRender() {
			// if a previous label was rendered, remove everything concerning that rendering
			this.labelRendering = generateLabelRender(this.labelRendering, this.mathJaxLabel)
			// add the label rendering to the visualization element
			this.visualization.add(this.labelRendering)
			this.update()
			this.updateTheme()
		}

		protected anchorPos: DirectionInfo
		protected labelPos: DirectionInfo
		protected abstract updatePositionedLabel(): void
	}
	return PositionLabelable
}

export function PathLabelable<TBase extends AbstractConstructor<PathComponent>>(Base: TBase) {
	abstract class PathLabelable extends Base {
		protected mathJaxLabel: MathJaxProperty
		protected labelRendering: SVG.Element
		protected labelDistance: SliderProperty
		protected labelColor: ColorProperty
		protected labelSide: BooleanProperty

		constructor(...args: any[]) {
			super(...args)

			//label section
			this.properties.add(PropertyCategories.label, new SectionHeaderProperty("Label", undefined, "label:header"))

			this.mathJaxLabel = new MathJaxProperty(undefined, undefined, "label:label")
			this.mathJaxLabel.addChangeListener((ev) => this.generateLabelRender())
			this.properties.add(PropertyCategories.label, this.mathJaxLabel)

			this.labelDistance = new SliderProperty(
				"Gap",
				-0.5,
				1,
				0.01,
				new SVG.Number(0.12, "cm"),
				undefined,
				undefined,
				"label:gap"
			)
			this.labelDistance.addChangeListener((ev) => this.updatePathLabel())
			this.properties.add(PropertyCategories.label, this.labelDistance)

			this.labelColor = new ColorProperty("Color", null, undefined, undefined, "label:color")
			this.labelColor.addChangeListener((ev) => {
				this.updateTheme()
				this.update()
			})
			this.properties.add(PropertyCategories.label, this.labelColor)

			this.labelSide = new BooleanProperty("Switch side", undefined, undefined, undefined, "label:side")
			this.labelSide.addChangeListener((ev) => this.updatePathLabel())
			this.properties.add(PropertyCategories.label, this.labelSide)
		}

		public toJson(): PathSaveObject {
			const data = super.toJson() as PathSaveObject & { label?: PathLabel }

			if (this.mathJaxLabel.value) {
				let label: PathLabel = {
					value: this.mathJaxLabel.value,
					otherSide: this.labelSide.value ? true : undefined,
					distance: this.labelDistance.value.value != 0.12 ? this.labelDistance.value : undefined,
					color: this.labelColor.value ? this.labelColor.value.toString() : undefined,
				}
				data.label = label
			}

			return data
		}

		protected applyJson(saveObject: PathSaveObject & { label?: PathLabel }): void {
			super.applyJson(saveObject)

			if (saveObject.label) {
				this.labelSide.value = saveObject.label.otherSide ?? false
				if (saveObject.label.distance) {
					if (typeof saveObject.label.distance != "string") {
						// SVG.Number as object
						this.labelDistance.value = new SVG.Number(
							saveObject.label.distance.value,
							saveObject.label.distance.unit
						)
					} else {
						// SVG.Number as string
						this.labelDistance.value = new SVG.Number(saveObject.label.distance)
					}
				} else {
					this.labelDistance.value = new SVG.Number(0.12, "cm")
				}
				this.mathJaxLabel.value = saveObject.label.value
				this.labelColor.value = saveObject.label.color ? new SVG.Color(saveObject.label.color) : null
				this.generateLabelRender()
			}
		}

		public redrawText(): void {
			if (this.labelRendering) {
				this.generateLabelRender()
			}
			super.redrawText()
		}

		/**
		 * Generate a label visualization via mathjax
		 */
		protected generateLabelRender(): void {
			this.labelRendering = generateLabelRender(this.labelRendering, this.mathJaxLabel)
			// add the label rendering to the visualization element
			this.visualization.add(this.labelRendering)
			this.update()
			this.updateTheme()
		}

		protected buildTikzPathLabel(to: CircuitikzTo) {
			if (this.mathJaxLabel.value) {
				let distVal = this.labelDistance.value.convertToUnit("cm").minus(0.12).value
				let distStr = roundTikz(distVal) + "cm"
				let shouldDist = this.labelDistance.value && Math.abs(distVal) > 0.0001

				let latexStr = this.mathJaxLabel.value ? "$" + this.mathJaxLabel.value + "$" : ""
				latexStr =
					latexStr && this.labelColor.value ?
						"\\textcolor" + this.labelColor.value.toTikzString() + "{" + latexStr + "}"
					:	latexStr

				to.options.push("l" + (this.labelSide.value ? "_" : "") + "={" + latexStr + "}")
				if (shouldDist) {
					to.options.push("label distance=" + distStr)
				}
			}
		}

		protected updatePathLabel(): void {
			const path = this.placedPath()
			if (!this.mathJaxLabel.value || !this.labelRendering || !path) {
				return
			}
			const placement = placeLabel(
				path,
				{
					align: EnvironmentVariableController.instance.getGlobalSettings()
						.labelOrientation as LabelOptions["align"],
					below: this.labelSide.value,
					// the gap includes the default distance, see buildTikzPathLabel
					distance: this.labelDistance.value.convertToUnit("cm").minus(0.12).value * UNIT_PT.cm,
				},
				labelMetrics(this.labelRendering),
				labelFont()
			)
			moveLabel(this.labelRendering, placement, this.referencePoints[0])
		}
	}
	return PathLabelable
}

const metricsOfLabels = new WeakMap<SVG.Element, TextMetrics>()

/** The size of the box which LaTeX typesets for a label, in pt. The origin of the label is the start of its baseline. */
export function labelMetrics(labelRendering: SVG.Element): TextMetrics {
	return metricsOfLabels.get(labelRendering)
}

export function generateLabelRender(labelRendering: SVG.Element, mathJaxLabel: MathJaxProperty): SVG.Element {
	// if a previous label was rendered, remove everything concerning that rendering
	if (labelRendering) {
		let removeIDs = new Set<string>()
		for (const element of labelRendering.find("use")) {
			removeIDs.add(element.node.getAttribute("xlink:href"))
		}

		for (const id of removeIDs) {
			CanvasController.instance.canvas.find(id)[0]?.remove()
		}
		labelRendering.remove()
	}
	// CircuiTikZ sets labels in the font size of the document, i.e. \normalsize
	const transformGroup = renderMathJax(mathJaxLabel.value, defaultFontSize.size)
	// remove the current label and substitute with a new group element
	labelRendering = new SVG.G()
	labelRendering.addClass("pointerNone")
	labelRendering.add(transformGroup.element)
	metricsOfLabels.set(labelRendering, {
		w: transformGroup.width / PX,
		h: (transformGroup.height * (1 + transformGroup.baselineAlignmentRatio)) / PX,
		d: (-transformGroup.height * transformGroup.baselineAlignmentRatio) / PX,
	})
	return labelRendering
}
