import * as SVG from "@svgdotjs/svg.js"
import {
	CircuitComponent,
	type ComponentSaveObject,
	currentEditor,
	EnvironmentVariableController,
	namesInUse,
	type PropertiesCollection,
	renderMathJax,
} from "../internal"
import type { TextMetrics } from "../ctikz/runtime"
import { PX } from "../ctikz/svg"
import type { Component } from "../model/component"
import { type AnyComponent, writeComponent } from "../model/kinds/components"
import type { Row } from "../model/rows"
import type { Surroundings } from "../model/surroundings"
import { labelFont } from "../utils/symbolDrawing"
import { fontSizeInPt } from "../utils/textHelper"
import { ModelRows } from "./modelRows"

/** The boxes that LaTeX typesets for formulas in pt, see Measure. They don't change as long as the font size is the same */
const sizes = new Map<string, TextMetrics>()
const sizeKey = (tex: string) => `${labelFont().size} ${tex}`

/** A formula with its baseline at y = 0, in \normalsize: CircuiTikZ sets labels in the font size of the document */
function renderFormula(tex: string): SVG.G {
	const { element, width, height, baselineAlignmentRatio } = renderMathJax(tex, fontSizeInPt())
	const label = new SVG.G()
	label.addClass("pointerNone")
	label.add(element)
	sizes.set(sizeKey(tex), {
		w: width / PX,
		h: (height * (1 + baselineAlignmentRatio)) / PX,
		d: (-height * baselineAlignmentRatio) / PX,
	})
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
	public data: C
	/** Only for components that were selected once: the properties are slow to build */
	private rows: ModelRows<C> | null = null

	protected abstract createRows(isTaken: (name: string) => boolean): Row<C>[]
	/** Draws the data. Called for each step of a drag, so it keeps what is the same. */
	protected abstract redraw(): void

	/** A move: nothing in the panel depends on it */
	protected move(values: Partial<C>) {
		this.isMoving = true
		try {
			this.change(values)
		} finally {
			this.isMoving = false
		}
	}
	private isMoving = false

	/** Changes the document, which then calls `show`. Until the component is placed, it is only changed here. */
	protected change(values: Partial<C>) {
		const { document } = currentEditor
		if (document.has(this.data.id)) {
			document.update(this.data.id, values)
		} else {
			this.show({ ...this.data, ...values })
		}
	}

	public show(data: C): void {
		this.data = data
		if (this.isMoving) {
			this.redraw()
		} else {
			this.update()
		}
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
		return writeComponent(this.data as Component as AnyComponent) as ComponentSaveObject
	}

	public get unknownFields(): Readonly<Record<string, unknown>> {
		return this.data.unknown
	}

	public load(data: C): void {
		this.data = data
		this.finishLoading()
		this.update()
	}
}
