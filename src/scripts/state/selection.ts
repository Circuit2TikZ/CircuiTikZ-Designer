import type { ComponentId } from "../model/component.ts"
import type { CircuitDocument } from "./circuitDocument.ts"

/** Which components are selected. Only whole groups, never their members. */
export class Selection {
	private selected: ReadonlySet<ComponentId> = new Set()
	private referenceId: ComponentId | null = null
	private readonly listeners = new Set<() => void>()
	private readonly document: CircuitDocument

	constructor(document: CircuitDocument) {
		this.document = document
		// Selected is only what is there, e.g. not what was deleted or is in a group now
		document.subscribe((changes) => {
			if (changes.some(({ type }) => type === "remove" || type === "move")) {
				const ids = [...this.selected].filter((id) => this.isOnTop(id))
				if (ids.length < this.selected.size) {
					this.set(ids, true)
				}
			}
		})
	}

	/** In drawing order */
	public get ids(): readonly ComponentId[] {
		return this.document.components.map(({ id }) => id).filter((id) => this.selected.has(id))
	}

	public get size(): number {
		return this.selected.size
	}

	public has(id: ComponentId): boolean {
		return this.selected.has(id)
	}

	/** The component that the others are aligned with, if one was chosen */
	public get reference(): ComponentId | null {
		return this.referenceId
	}

	/** @param keepsReference whether the reference stays if it is still selected */
	public set(ids: Iterable<ComponentId>, keepsReference = false) {
		this.selected = new Set([...ids].filter((id) => this.isOnTop(id)))
		if (!keepsReference || this.referenceId === null || !this.selected.has(this.referenceId)) {
			this.referenceId = null
		}
		this.notify()
	}

	public add(ids: Iterable<ComponentId>) {
		this.set([...this.selected, ...ids], true)
	}

	public remove(ids: Iterable<ComponentId>) {
		const removed = new Set(ids)
		this.set(
			[...this.selected].filter((id) => !removed.has(id)),
			true
		)
	}

	public clear() {
		this.set([])
	}

	public setReference(id: ComponentId | null) {
		this.referenceId = id !== null && this.selected.has(id) ? id : null
		this.notify()
	}

	/**
	 * Calls the listener each time something is selected, also if it was selected before. If a selected component is
	 * removed, this is before the listeners of the document know about it.
	 *
	 * @returns a function that ends it
	 */
	public subscribe(listener: () => void): () => void {
		this.listeners.add(listener)
		return () => this.listeners.delete(listener)
	}

	private notify() {
		this.listeners.forEach((listener) => listener())
	}

	private isOnTop(id: ComponentId): boolean {
		return this.document.has(id) && this.document.parentOf(id) === null
	}
}
