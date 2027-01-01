import { pinTitle, type PinLabel, type SetPinLabel } from "../../../ctikz/pinLabels"
import { EditableProperty } from "./editableProperty"
import { PinLabelProperty } from "./pinLabelProperty"

/** The labels of the pins of a component, one row for each pin. The pins can change, e.g. with the number of inputs. */
export class PinLabelsProperty extends EditableProperty<undefined> {
	protected readonly rows = new Map<string, PinLabelProperty>()
	/** the pins that the component has. There can also be labels of other pins, which come back with the pin. */
	private pins: string[] = []
	private readonly container = document.createElement("div")
	/** are called after the pins have changed */
	private readonly pinListeners = new Set<() => void>()

	/**
	 * @param resolveDefault what is drawn at a pin if nothing is set, e.g. the "D" of a D flip-flop
	 * @param onChange is called when the user changes a label
	 */
	public constructor(
		private readonly resolveDefault: (pin: string) => PinLabel,
		private readonly onChange: () => void,
		id = ""
	) {
		super(undefined, "", id)
	}

	public eq(): boolean {
		return true
	}

	/** The labels which are set, by the names of the pins */
	public get labels(): Record<string, SetPinLabel> {
		return Object.fromEntries([...this.rows].map(([pin, row]) => [pin, row.value]))
	}

	/** Sets these labels and no others, without calling `onChange` */
	public set labels(labels: Record<string, SetPinLabel>) {
		for (const pin of Object.keys(labels)) {
			this.rowOf(pin)
		}
		for (const [pin, row] of this.rows) {
			row.value = labels[pin] ?? {}
		}
	}

	/** Shows the rows of these pins */
	public showPins(pins: string[]) {
		const changed = pins.length !== this.pins.length || pins.some((pin, i) => pin !== this.pins[i])
		this.pins = pins
		for (const pin of pins) {
			this.rowOf(pin).updateHTML()
		}
		if (changed) {
			this.placeRows()
			this.pinListeners.forEach((listener) => listener())
		}
	}

	protected createRow(pin: string): PinLabelProperty {
		const row = new PinLabelProperty(pinTitle(pin), () => this.resolveDefault(pin), `${this.id}:${pin}`)
		row.addChangeListener(() => this.onChange())
		row.onFinish = () => this.onFinish()
		return row
	}

	private rowOf(pin: string): PinLabelProperty {
		let row = this.rows.get(pin)
		if (!row) {
			row = this.createRow(pin)
			this.rows.set(pin, row)
		}
		return row
	}

	/** Puts the rows into the container in the order of the pins. Rows that stay aren't moved, they would lose the focus. */
	private placeRows() {
		const elements = this.pins.map((pin) => this.rowOf(pin).getHTMLElement())
		const shown = new Set(elements)
		for (const element of Array.from(this.container.children) as HTMLElement[]) {
			if (!shown.has(element)) {
				element.remove()
			}
		}
		elements.forEach((element, i) => {
			if (this.container.children[i] !== element) {
				this.container.insertBefore(element, this.container.children[i] ?? null)
			}
		})
	}

	public buildHTML(): HTMLElement {
		this.placeRows()
		return this.container
	}

	public updateHTML(): void {
		for (const pin of this.pins) {
			this.rowOf(pin).updateHTML()
		}
	}

	protected disable(disabled = true): void {
		for (const row of this.rows.values()) {
			row.disabled = disabled
		}
	}

	public getMultiEditVersion(properties: PinLabelsProperty[]): PinLabelsProperty {
		return new MultiPinLabelsProperty(properties, this.id)
	}

	/** The pins that all of these have */
	protected static commonPins(properties: PinLabelsProperty[]): string[] {
		return properties[0].pins.filter((pin) => properties.every((property) => property.pins.includes(pin)))
	}

	protected static rowsOf(properties: PinLabelsProperty[], pin: string): PinLabelProperty[] {
		return properties.map((property) => property.rowOf(pin))
	}

	protected static listen(properties: PinLabelsProperty[], listener: () => void) {
		properties.forEach((property) => property.pinListeners.add(listener))
	}

	protected static unlisten(properties: PinLabelsProperty[], listener: () => void) {
		properties.forEach((property) => property.pinListeners.delete(listener))
	}
}

/** The pins that all of several components have */
class MultiPinLabelsProperty extends PinLabelsProperty {
	private readonly update = () => this.showPins(PinLabelsProperty.commonPins(this.properties))

	public constructor(
		private readonly properties: PinLabelsProperty[],
		id: string
	) {
		super(
			() => ({ text: "", clock: false, negated: false }),
			() => {},
			id
		)
		PinLabelsProperty.listen(properties, this.update)
		this.update()
	}

	protected createRow(pin: string): PinLabelProperty {
		const rows = PinLabelsProperty.rowsOf(this.properties, pin)
		const row = rows[0].getMultiEditVersion(rows)
		row.onFinish = () => this.onFinish()
		return row
	}

	public remove() {
		PinLabelsProperty.unlisten(this.properties, this.update)
		super.remove()
	}
}
