import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	defaultStroke,
	generateLabelRender,
	MathJaxProperty,
	PathComponent,
	PathSaveObject,
	PropertyCategories,
	SectionHeaderProperty,
	SliderProperty,
	CircuitikzTo,
	ChoiceProperty,
	ChoiceEntry,
	labelMetrics,
	EnvironmentVariableController,
} from "../internal"
import {
	drawVoltage,
	type PlacedPath,
	voltageDefaults,
	type VoltageOptions,
	voltageSetting,
} from "../ctikz/annotations"
import { labelFont, moveLabel, renderAnnotation } from "../utils/symbolDrawing"

export type VoltageLabel = {
	label: string
	dist?: number
	bump?: number
	shift?: number
	pos?: string
	dir?: string
	style?: string
}

const voltageDirectionChoices: ChoiceEntry[] = [
	{ key: "", name: "default" },
	{ key: ">", name: "forward" },
	{ key: "<", name: "backward" },
]

const voltagePositionChoices: ChoiceEntry[] = [
	{ key: "", name: "default" },
	{ key: "_", name: "below" },
	{ key: "^", name: "above" },
]

const voltageStyleChoices: ChoiceEntry[] = [
	{ key: "", name: "default" },
	{ key: "american", name: "american" },
	{ key: "raised", name: "raised" },
	{ key: "straight", name: "straight" },
	{ key: "european", name: "european" },
]

export interface Voltageable {
	voltageLabel: MathJaxProperty
	voltageLabelRendering: SVG.Element
	voltageArrowRendering: SVG.Element
	voltageRendering: SVG.Element

	bumpB: SliderProperty
	distanceFromNode: SliderProperty
	voltageShift: SliderProperty
	switchSide: ChoiceProperty<ChoiceEntry>
	switchDirection: ChoiceProperty<ChoiceEntry>
}

export function Voltageable<TBase extends AbstractConstructor<PathComponent>>(Base: TBase) {
	abstract class Voltageable extends Base {
		protected voltageLabel: MathJaxProperty
		protected voltageLabelRendering: SVG.Element
		protected voltageArrowRendering: SVG.Element
		protected voltageRendering: SVG.Element

		protected voltageBumpB: SliderProperty
		protected voltageDistanceFromNode: SliderProperty
		protected voltageShift: SliderProperty
		protected voltagePosition: ChoiceProperty<ChoiceEntry>
		protected voltageDirection: ChoiceProperty<ChoiceEntry>
		protected voltageStyle: ChoiceProperty<ChoiceEntry>

		/** The keys and defaults of "Bump" and "Distance from node", which depend on the component */
		private bumpSetting = voltageSetting("", "bump b")
		private distanceSetting = voltageSetting("", "distance from node")

		constructor(...args: any[]) {
			super(...args)
			this.properties.add(
				PropertyCategories.voltage,
				new SectionHeaderProperty("Voltage label", undefined, "voltage:header")
			)

			this.voltageLabel = new MathJaxProperty(undefined, undefined, "voltage:label")
			this.voltageLabel.addChangeListener((ev) => this.generateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageLabel)

			this.voltageStyle = new ChoiceProperty(
				"Style",
				voltageStyleChoices,
				voltageStyleChoices[0],
				undefined,
				"voltage:style"
			)
			this.voltageStyle.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageStyle)

			this.voltagePosition = new ChoiceProperty(
				"Position",
				voltagePositionChoices,
				voltagePositionChoices[0],
				undefined,
				"voltage:position"
			)
			this.voltagePosition.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltagePosition)

			this.voltageDirection = new ChoiceProperty(
				"Direction",
				voltageDirectionChoices,
				voltageDirectionChoices[0],
				undefined,
				"voltage:direction"
			)
			this.voltageDirection.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageDirection)

			this.voltageBumpB = new SliderProperty(
				"Bump",
				0,
				5,
				0.1,
				new SVG.Number(this.bumpSetting.defaultValue, ""),
				false,
				"How much the voltage arrow should bump away from the component",
				"voltage:bump"
			)
			this.voltageBumpB.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageBumpB)

			this.voltageDistanceFromNode = new SliderProperty(
				"Distance from node",
				0,
				1,
				0.1,
				new SVG.Number(this.distanceSetting.defaultValue, ""),
				true,
				"How far away from the component the voltage arrow should start/end",
				"voltage:distance"
			)
			this.voltageDistanceFromNode.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageDistanceFromNode)

			this.voltageShift = new SliderProperty(
				"Voltage shift",
				-1,
				2,
				0.1,
				new SVG.Number(0, ""),
				false,
				undefined,
				"voltage:shift"
			)
			this.voltageShift.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageShift)
		}

		/**
		 * Sets the properties to the defaults of a component. For the constructors of the components.
		 *
		 * @param name the path style
		 */
		protected setVoltageDefaults(name: string): void {
			this.bumpSetting = voltageSetting(name, "bump b")
			this.distanceSetting = voltageSetting(name, "distance from node")
			for (const [property, { defaultValue }] of [
				[this.voltageBumpB, this.bumpSetting],
				[this.voltageDistanceFromNode, this.distanceSetting],
			] as const) {
				// setting a value builds the HTML element, which most components don't need yet
				if (property.value.value != defaultValue) {
					property.value = new SVG.Number(defaultValue, "")
				}
			}
		}

		public redrawText(): void {
			if (this.voltageLabelRendering) {
				this.generateVoltageRender()
			}
			super.redrawText()
		}

		protected generateVoltageRender(): void {
			this.voltageLabelRendering = generateLabelRender(this.voltageLabelRendering, this.voltageLabel)
			this.voltageLabelRendering.fill(defaultStroke)

			// the group of the previous rendering, its label was already removed
			this.voltageRendering?.remove()
			this.voltageRendering = new SVG.G()
			this.voltageRendering.add(this.voltageLabelRendering)
			this.visualization.add(this.voltageRendering)
			this.update()
			this.updateTheme()
		}

		private voltageOptions(): VoltageOptions {
			return {
				style: (this.voltageStyle.value.key ||
					EnvironmentVariableController.instance.getGlobalSettings().voltages) as VoltageOptions["style"],
				position: this.voltagePosition.value.key as VoltageOptions["position"],
				direction: this.voltageDirection.value.key as VoltageOptions["direction"],
				settings: {
					"voltage/shift": this.voltageShift.value.value,
					[this.bumpSetting.key]: this.voltageBumpB.value.value,
					[this.distanceSetting.key]: this.voltageDistanceFromNode.value.value,
				},
			}
		}

		protected updateVoltageRender(): void {
			this.voltageArrowRendering?.remove()
			this.voltageArrowRendering = null
			const path = this.placedPath()
			if (this.voltageLabel.value == "" || !this.voltageLabelRendering || !path) {
				return
			}
			const size = labelMetrics(this.voltageLabelRendering)
			const voltage = drawVoltage(path, this.voltageOptions(), size, labelFont())
			this.voltageArrowRendering = renderAnnotation(voltage, this.referencePoints[0])
			this.voltageRendering.add(this.voltageArrowRendering)
			moveLabel(this.voltageLabelRendering, voltage.label, this.referencePoints[0])
		}

		protected voltageIsBackward(path: PlacedPath): boolean {
			return this.voltageLabel.value != "" && voltageDefaults(path, this.voltageOptions()).backward
		}

		public toJson(): PathSaveObject {
			const data = super.toJson() as PathSaveObject & { voltage?: VoltageLabel }

			if (this.voltageLabel.value != "") {
				const voltageLabel: VoltageLabel = { label: this.voltageLabel.value }
				voltageLabel.bump =
					this.voltageBumpB.value.value != this.bumpSetting.defaultValue ?
						this.voltageBumpB.value.value
					:	undefined
				voltageLabel.dist =
					this.voltageDistanceFromNode.value.value != this.distanceSetting.defaultValue ?
						this.voltageDistanceFromNode.value.value
					:	undefined
				voltageLabel.shift = this.voltageShift.value.value != 0 ? this.voltageShift.value.value : undefined
				voltageLabel.dir =
					this.voltageDirection.value.key != voltageDirectionChoices[0].key ?
						this.voltageDirection.value.key
					:	undefined
				voltageLabel.pos =
					this.voltagePosition.value.key != voltagePositionChoices[0].key ?
						this.voltagePosition.value.key
					:	undefined
				voltageLabel.style =
					this.voltageStyle.value.key != voltageStyleChoices[0].key ? this.voltageStyle.value.key : undefined
				data.voltage = voltageLabel
			}

			return data
		}

		protected applyJson(saveObject: PathSaveObject & { voltage?: VoltageLabel }): void {
			super.applyJson(saveObject)

			if (saveObject.voltage) {
				this.voltageLabel.value = saveObject.voltage.label
				if (saveObject.voltage.shift) {
					this.voltageShift.value = new SVG.Number(saveObject.voltage.shift, "")
				}
				if (saveObject.voltage.bump != undefined) {
					this.voltageBumpB.value = new SVG.Number(saveObject.voltage.bump, "")
				}
				if (saveObject.voltage.dist != undefined) {
					this.voltageDistanceFromNode.value = new SVG.Number(saveObject.voltage.dist, "")
				}
				if (saveObject.voltage.dir) {
					this.voltageDirection.value = voltageDirectionChoices.find(
						(value) => value.key == saveObject.voltage.dir
					)
				}
				if (saveObject.voltage.pos) {
					this.voltagePosition.value = voltagePositionChoices.find(
						(value) => value.key == saveObject.voltage.pos
					)
				}
				if (saveObject.voltage.style) {
					this.voltageStyle.value = voltageStyleChoices.find((value) => value.key == saveObject.voltage.style)
				}
				this.generateVoltageRender()
			}
		}

		protected buildTikzVoltage(to: CircuitikzTo): void {
			if (this.voltageLabel.value != "") {
				const options = to.options

				let voltageString = "v"
				if (this.voltagePosition.value.key != voltagePositionChoices[0].key) {
					voltageString += this.voltagePosition.value.key
				}
				if (this.voltageDirection.value.key != voltageDirectionChoices[0].key) {
					voltageString += this.voltageDirection.value.key
				}
				voltageString += "=$" + this.voltageLabel.value + "$"
				options.push(voltageString)

				if (this.voltageDistanceFromNode.value.value != this.distanceSetting.defaultValue) {
					options.push(`${this.distanceSetting.key}=${this.voltageDistanceFromNode.value.value}`)
				}

				if (this.voltageBumpB.value.value != this.bumpSetting.defaultValue) {
					options.push(`${this.bumpSetting.key}=${this.voltageBumpB.value.value}`)
				}

				if (this.voltageShift.value.value != 0) {
					options.push("voltage/shift=" + this.voltageShift.value.value.toString())
				}

				if (this.voltageStyle.value.key != voltageStyleChoices[0].key) {
					options.push("voltage=" + this.voltageStyle.value.key)
				}
			}
		}
	}
	return Voltageable
}
