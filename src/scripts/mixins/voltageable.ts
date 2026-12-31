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
	ChoiceProperty,
	ChoiceEntry,
	labelMetrics,
	EnvironmentVariableController,
	tikzMath,
	MAX_FACTOR,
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

export function Voltageable<TBase extends AbstractConstructor<BipoleComponent>>(Base: TBase) {
	abstract class Voltageable extends Base {
		protected voltageLabel: MathJaxProperty
		protected voltageLabelRendering: SVG.Element
		protected voltageArrowRendering: SVG.Element
		protected voltageRendering: SVG.Element

		// null: they follow the global defaults
		protected voltageBumpB: DefaultableSliderProperty
		protected voltageDistanceFromNode: DefaultableSliderProperty
		protected voltageShift: DefaultableSliderProperty
		protected voltagePosition: ChoiceProperty<ChoiceEntry>
		protected voltageDirection: ChoiceProperty<ChoiceEntry>
		protected voltageStyle: ChoiceProperty<ChoiceEntry>

		/** The keys and defaults of "Bump" and "Distance from node", which depend on the component */
		private bumpSetting = voltageSetting(this.tikzName, "bump b")
		private distanceSetting = voltageSetting(this.tikzName, "distance from node")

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

			this.voltageBumpB = new DefaultableSliderProperty(
				"Bump",
				0,
				5,
				0.1,
				null,
				() => this.voltageSettingInEffect(this.bumpSetting),
				{ min: -MAX_FACTOR, max: MAX_FACTOR },
				"How much the voltage arrow should bump away from the component",
				"voltage:bump"
			)
			this.voltageBumpB.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageBumpB)

			this.voltageDistanceFromNode = new DefaultableSliderProperty(
				"Node distance",
				0,
				// at 1, both ends are at the nodes: CircuiTikZ has no direction to move the voltage away from the line
				0.99,
				0.1,
				null,
				() => this.voltageSettingInEffect(this.distanceSetting),
				{ min: 0, max: 0.99 },
				"How far away from the component the voltage arrow should start/end",
				"voltage:distance"
			)
			this.voltageDistanceFromNode.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageDistanceFromNode)

			this.voltageShift = new DefaultableSliderProperty(
				"Voltage shift",
				-1,
				2,
				0.1,
				null,
				() => this.voltageSettingInEffect({ key: "voltage/shift", defaultValue: 0 }),
				{ min: -MAX_FACTOR, max: MAX_FACTOR },
				undefined,
				"voltage:shift"
			)
			this.voltageShift.addChangeListener((ev) => this.updateVoltageRender())
			this.properties.add(PropertyCategories.voltage, this.voltageShift)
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

		/** The value of a setting while the component follows the global defaults */
		private voltageSettingInEffect(setting: { key: string; defaultValue: number }): number {
			return this.placedPath()?.setting(setting.key) ?? setting.defaultValue
		}

		/** The settings which the component sets itself, the others follow the global defaults */
		private ownVoltageSettings(): Record<string, number> {
			const settings: Record<string, number> = {}
			for (const [key, property] of [
				["voltage/shift", this.voltageShift],
				[this.bumpSetting.key, this.voltageBumpB],
				[this.distanceSetting.key, this.voltageDistanceFromNode],
			] as const) {
				if (property.value !== null) {
					settings[key] = property.value
				}
			}
			return settings
		}

		private voltageOptions(): VoltageOptions {
			return {
				style: (this.voltageStyle.value.key ||
					EnvironmentVariableController.instance.getGlobalSettings().voltages) as VoltageOptions["style"],
				position: this.voltagePosition.value.key as VoltageOptions["position"],
				direction: this.voltageDirection.value.key as VoltageOptions["direction"],
				settings: this.ownVoltageSettings(),
			}
		}

		protected updateVoltageRender(): void {
			this.voltageArrowRendering?.remove()
			this.voltageArrowRendering = null
			const path = this.placedPath()
			// what "default" means may have changed
			for (const property of [this.voltageShift, this.voltageBumpB, this.voltageDistanceFromNode]) {
				property.updateHTML()
			}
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

		public toJson(): BipoleSaveObject {
			const data = super.toJson() as BipoleSaveObject & { voltage?: VoltageLabel }

			if (this.voltageLabel.value != "") {
				const voltageLabel: VoltageLabel = { label: this.voltageLabel.value }
				// a missing value follows the global defaults
				voltageLabel.bump = this.voltageBumpB.value ?? undefined
				voltageLabel.dist = this.voltageDistanceFromNode.value ?? undefined
				voltageLabel.shift = this.voltageShift.value ?? undefined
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

		protected applyJson(saveObject: BipoleSaveObject & { voltage?: VoltageLabel }): void {
			super.applyJson(saveObject)

			if (saveObject.voltage) {
				this.voltageLabel.value = saveObject.voltage.label
				this.voltageShift.value = saveObject.voltage.shift ?? null
				this.voltageBumpB.value = saveObject.voltage.bump ?? null
				this.voltageDistanceFromNode.value = saveObject.voltage.dist ?? null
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

		protected updateAnnotations(): void {
			super.updateAnnotations()
			this.updateVoltageRender()
		}

		protected buildTikzAnnotations(to: CircuitikzTo): void {
			super.buildTikzAnnotations(to)
			if (this.voltageLabel.value != "") {
				const options = to.options

				let voltageString = "v"
				if (this.voltagePosition.value.key != voltagePositionChoices[0].key) {
					voltageString += this.voltagePosition.value.key
				}
				if (this.voltageDirection.value.key != voltageDirectionChoices[0].key) {
					voltageString += this.voltageDirection.value.key
				}
				voltageString += "=" + tikzMath(this.voltageLabel.value)
				options.push(voltageString)

				// a value the component sets is written even if it is CircuiTikZ's: the global defaults may differ
				if (this.voltageDistanceFromNode.value !== null) {
					options.push(`${this.distanceSetting.key}=${this.voltageDistanceFromNode.value}`)
				}

				if (this.voltageBumpB.value !== null) {
					options.push(`${this.bumpSetting.key}=${this.voltageBumpB.value}`)
				}

				if (this.voltageShift.value !== null) {
					options.push("voltage/shift=" + this.voltageShift.value.toString())
				}

				if (this.voltageStyle.value.key != voltageStyleChoices[0].key) {
					options.push("voltage=" + this.voltageStyle.value.key)
				}
			}
		}
	}
	return Voltageable
}
