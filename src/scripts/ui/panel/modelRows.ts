import * as SVG from "@svgdotjs/svg.js"
import { BooleanProperty } from "./inputs/booleanProperty"
import { ChoiceProperty } from "./inputs/choiceProperty"
import { ColorProperty } from "./inputs/colorProperty"
import { DefaultableColorProperty } from "./inputs/defaultableColorProperty"
import { DefaultableSliderProperty } from "./inputs/defaultableSliderProperty"
import { DefaultableSwitchProperty } from "./inputs/defaultableSwitchProperty"
import { ImportedOptionsProperty } from "./inputs/importedOptionsProperty"
import { InfoProperty } from "./inputs/infoProperty"
import { MathJaxProperty } from "./inputs/mathjaxProperty"
import { PinLabelProperty } from "./inputs/pinLabelProperty"
import { PinLabelsProperty } from "./inputs/pinLabelsProperty"
import { RadioButtonProperty } from "./inputs/radioButtonProperty"
import { SectionHeaderProperty } from "./inputs/sectionHeaderProperty"
import { SliderProperty } from "./inputs/sliderProperty"
import { TextAreaProperty } from "./inputs/textAreaProperty"
import { TextProperty } from "./inputs/textProperty"
import type { EditableProperty } from "./inputs/editableProperty"
import { type PropertiesCollection, PropertyCategories } from "./propertiesCollection"
import { hexColor } from "../../model/color"
import type { Row } from "../../model/rows"

/** A property of the old panel and how it shows a new version of its row */
interface Binding<Data> {
	property: EditableProperty<any>
	show(row: Row<Data>): void
}

/**
 * Shows the rows of a component from `model/` in the old panel. Only until the panel uses the rows itself.
 *
 * @param rowNow the row as it is at the moment: another change can have replaced the one of the beginning
 * @param change is called with the new fields when the user changed a value
 */
function bind<Data>(first: Row<Data>, rowNow: () => Row<Data>, change: (values: Partial<Data>) => void): Binding<Data> {
	type RowOf<Type extends Row<Data>["type"]> = Extract<Row<Data>, { type: Type }>
	const { label, tooltip, id } = first

	/** @param convert the value of the row to the one of the property and back */
	function editable<Value, Shown>(
		property: EditableProperty<Shown>,
		toShown: (value: Value) => Shown,
		toValue: (shown: Shown) => Value,
		isSame: (a: Value, b: Value) => boolean = Object.is
	): Binding<Data> {
		type Editable = { value: Value; set: (value: Value) => Partial<Data> }
		property.addChangeListener(({ value }) => change((rowNow() as unknown as Editable).set(toValue(value))))
		return {
			property,
			show(row) {
				const { value } = row as unknown as Editable
				// not if it is the same: the user may be typing in it
				if (!isSame(toValue(property.value), value)) {
					property.value = toShown(value)
				} else {
					// what "default" means may have changed
					property.updateHTML()
				}
			},
		}
	}
	const same = <T>(value: T) => value

	switch (first.type) {
		case "header":
			return { property: new SectionHeaderProperty(label, undefined, id), show: () => {} }
		case "info":
			return { property: new InfoProperty(label, first.value, tooltip, id), show: () => {} }
		case "switch":
			const property = new BooleanProperty(label, first.value, false, tooltip, id)
			property.disabled = first.disabled ?? false
			const binding = editable(property, same, same)
			return {
				property,
				show(row) {
					property.disabled = (row as RowOf<"switch">).disabled ?? false
					binding.show(row)
				},
			}
		case "defaultSwitch": {
			const inherited = () => (rowNow() as RowOf<"defaultSwitch">).inherited
			return editable(new DefaultableSwitchProperty(label, first.value, inherited, tooltip, id), same, same)
		}
		case "choice": {
			// a copy, since an entry can get another name
			const entries = first.entries.map((entry) => ({ ...entry }))
			const entryOf = (key: string) => entries.find((entry) => entry.key === key)
			const property = new ChoiceProperty(label, entries, entryOf(first.value), tooltip, id)
			const binding = editable(property, entryOf, ({ key }) => key)
			return {
				property,
				show(row) {
					;(row as RowOf<"choice">).entries.forEach(({ key, name }) => property.renameEntry(key, name))
					binding.show(row)
				},
			}
		}
		case "buttons": {
			const options = first.entries.map((entry) => ({ ...entry, isMaterialSymbol: true }))
			const optionOf = (key: string) => options.find((option) => option.key === key)
			const property = new RadioButtonProperty(label, options, optionOf(first.value), tooltip, id)
			return editable(property, optionOf, ({ key }) => key)
		}
		case "number": {
			const { value, unit, slider, typed } = first
			const toNumber = (value: number) => new SVG.Number(value, unit)
			return editable(
				new SliderProperty(label, slider.min, slider.max, slider.step, toNumber(value), typed, tooltip, id),
				toNumber,
				({ value }) => value
			)
		}
		case "defaultNumber": {
			const { value, slider, typed } = first
			const inherited = () => (rowNow() as RowOf<"defaultNumber">).inherited
			return editable(
				new DefaultableSliderProperty(
					label,
					slider.min,
					slider.max,
					slider.step,
					value,
					inherited,
					typed,
					tooltip,
					id
				),
				same,
				same
			)
		}
		case "color": {
			const toColor = (color: string | null) => (color === null ? null : new SVG.Color(color))
			return editable(
				new ColorProperty(label, toColor(first.value), undefined, tooltip, id),
				toColor,
				(color) => (color ? color.toHex() : null),
				(a, b) => (a && hexColor(a)) === (b && hexColor(b))
			)
		}
		case "defaultColor": {
			const inherited = () => (rowNow() as RowOf<"defaultColor">).inherited
			return editable(new DefaultableColorProperty(label, first.value, inherited, tooltip, id), same, same)
		}
		case "formula":
			return editable(new MathJaxProperty(first.value, tooltip, id), same, same)
		case "name": {
			const problem = (text: string) => (rowNow() as RowOf<"name">).problem(text)
			return editable(new TextProperty(label, first.value, tooltip, problem, id, true), same, same)
		}
		case "textArea":
			return editable(new TextAreaProperty(first.value, tooltip, id), same, same)
		case "symbolText": {
			const inherited = () => ({
				text: (rowNow() as RowOf<"symbolText">).inherited,
				clock: false,
				negated: false,
			})
			const toLabel = (text: string | null) => (text === null ? {} : { text })
			const property = new PinLabelProperty(label, inherited, id, first.problem, false)
			property.updateValue(toLabel(first.value), false, false)
			return editable(property, toLabel, ({ text }) => text ?? null)
		}
		case "pinLabels": {
			type Pins = RowOf<"pinLabels">
			const property: PinLabelsProperty = new PinLabelsProperty(
				(pin) => (rowNow() as Pins).inherited(pin),
				() => change((rowNow() as Pins).set(withoutEmpty(property.labels))),
				id
			)
			const show = (row: Row<Data>) => {
				const { value, pins } = row as Pins
				if (JSON.stringify(withoutEmpty(property.labels)) !== JSON.stringify(value)) {
					property.labels = value
				}
				property.showPins(pins)
			}
			show(first)
			return { property, show }
		}
		case "importedOptions": {
			const property = new ImportedOptionsProperty(label, tooltip, id)
			property.updateValue(first.value, false, false)
			property.drawn = first.drawn
			property.addChangeListener(({ value }) => change((rowNow() as RowOf<"importedOptions">).set(value)))
			return {
				property,
				show(row) {
					const { value, drawn } = row as RowOf<"importedOptions">
					property.updateValue(value, true, false)
					property.drawn = drawn
				},
			}
		}
	}
}

/** Without the pins whose labels aren't set */
const withoutEmpty = (labels: PinLabelsProperty["labels"]) =>
	Object.fromEntries(
		Object.entries(labels).filter(([, label]) => Object.values(label).some((value) => value !== undefined))
	)

/** The rows of a component as properties of the old panel */
export class ModelRows<Data> {
	private readonly bindings: Binding<Data>[]

	constructor(
		private rows: Row<Data>[],
		properties: PropertiesCollection,
		change: (values: Partial<Data>) => void,
		finish: () => void
	) {
		this.bindings = rows.map((row, i) => bind(row, () => this.rows[i], change))
		this.bindings.forEach(({ property }) => (property.onFinish = finish))
		this.bindings.forEach(({ property }, i) => properties.add(PropertyCategories[rows[i].category], property))
	}

	/** The rows of a component are always the same ones, only their contents change */
	public show(rows: Row<Data>[]) {
		this.rows = rows
		this.bindings.forEach((binding, i) => binding.show(rows[i]))
	}
}
