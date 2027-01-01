import { CircuitComponent, currentEditor, type PropertiesCollection } from "../internal"
import type { Component } from "../model/component"
import type { Row } from "../model/rows"
import { ModelRows } from "./modelRows"

/** Whether another component has the name */
function isTaken(name: string, except: Component, components = currentEditor.document.components): boolean {
	return components.some(
		(component) =>
			(name !== "" && component.id !== except.id && (component as { name?: string }).name === name) ||
			(component.members !== undefined && isTaken(name, except, component.members))
	)
}

/** What a move changes of the different geometries */
const PLACE_FIELDS = new Set(["position", "points", "start", "segments"])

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
	protected isMoving = false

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
		const isMove = this.isMoving || this.isOnlyMoved(data)
		this.data = data
		if (isMove) {
			this.redraw()
		} else {
			this.update()
		}
	}

	/** Whether only its place changed. The same data again isn't a move: then, something around it changed. */
	protected isOnlyMoved(data: C): boolean {
		const changed = (Object.keys(data) as (keyof C)[]).filter((field) => data[field] !== this.data[field])
		return changed.length > 0 && changed.every((field) => PLACE_FIELDS.has(field as string))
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
		return this.createRows((name) => isTaken(name, this.data))
	}

	public load(data: C): void {
		this.data = data
		this.finishLoading()
		this.update()
	}
}
