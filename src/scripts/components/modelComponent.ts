import * as SVG from "@svgdotjs/svg.js"
import {
	CircuitComponent,
	type ComponentSaveObject,
	EnvironmentVariableController,
	labelMetrics,
	namesInUse,
	type PropertiesCollection,
	renderLabel,
} from "../internal"
import type { TextMetrics } from "../ctikz/runtime"
import type { Component } from "../model/component"
import type { SavedFields } from "../model/feature"
import type { Row } from "../model/rows"
import type { Surroundings } from "../model/surroundings"
import { labelFont } from "../utils/symbolDrawing"
import { ModelRows } from "./modelRows"

/** The sizes of formulas, which don't change as long as the font size is the same */
const sizes = new Map<string, TextMetrics>()
const sizeKey = (tex: string) => `${labelFont().size} ${tex}`

export function renderFormula(tex: string): SVG.G {
	const label = renderLabel(tex)
	sizes.set(sizeKey(tex), labelMetrics(label))
	return label
}

function sizeOfFormula(tex: string): TextMetrics {
	if (!sizes.has(sizeKey(tex))) {
		renderFormula(tex)
	}
	return sizes.get(sizeKey(tex))
}

export const currentSurroundings = (): Surroundings => ({
	settings: EnvironmentVariableController.instance.getGlobalSettings(),
	font: labelFont(),
	measure: { formula: sizeOfFormula },
})

/** A formula on the canvas. It is only rendered again if its text or the font size changed. */
export class FormulaElement {
	private key: string
	public element: SVG.G | null = null

	/** @returns whether there is another element now */
	public show(tex: string): boolean {
		const key = tex && sizeKey(tex)
		if (key === this.key) {
			return false
		}
		this.key = key
		this.element?.remove()
		this.element = tex ? renderFormula(tex) : null
		return true
	}
}

/**
 * A component whose data and functions are in `model/`, for the code that still works with classes. It has the data and
 * the elements on the canvas, and translates between the two. Will be removed when nothing uses the classes any more.
 */
export abstract class ModelComponent<C extends Component> extends CircuitComponent {
	/** Is replaced, never changed in place */
	protected data: C
	/** Only for components that were selected once: the properties are slow to build */
	private rows: ModelRows<C> | null = null

	protected abstract read(saved: SavedFields): C
	protected abstract write(): object
	protected abstract createRows(isTaken: (name: string) => boolean): Row<C>[]
	/** Draws the data. Called for each step of a drag, so it keeps what is the same. */
	protected abstract redraw(): void

	/** A move: nothing in the panel depends on it */
	protected move(values: Partial<C>) {
		this.data = { ...this.data, ...values }
		this.redraw()
	}

	protected change(values: Partial<C>) {
		this.data = { ...this.data, ...values }
		this.update()
	}

	public update(): void {
		this.redraw()
		this.rows?.show(this.currentRows())
	}

	public override get properties(): PropertiesCollection {
		this.rows ??= new ModelRows(this.currentRows(), this.ownProperties, (values) => this.change(values))
		return this.ownProperties
	}

	private currentRows(): Row<C>[] {
		return this.createRows((name) => namesInUse(this).has(name))
	}

	/** Like the property of the other classes, see namesInUse */
	public get name(): { value: string } {
		return { value: (this.data as { name?: string }).name ?? "" }
	}

	public toJson(): ComponentSaveObject {
		return this.write() as ComponentSaveObject
	}

	protected applyJson(saved: ComponentSaveObject): void {
		super.applyJson(saved)
		this.data = this.read(saved as unknown as SavedFields)
		this.unknownFields = this.data.unknown
		this.update()
	}
}
