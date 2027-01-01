import type { Component, ComponentId } from "../model/component.ts"
import type { CircuitDocument } from "./circuitDocument.ts"

/** Which components are selected, also in groups. Never a group together with something in it: that is selected with it. */
export class Selection {
	private selected: ReadonlySet<ComponentId> = new Set()
	private referenceId: ComponentId | null = null
	private readonly listeners = new Set<() => void>()
	private readonly document: CircuitDocument

	constructor(document: CircuitDocument) {
		this.document = document
		// Selected is only what is there, e.g. not what was deleted or is in a selected group now
		document.subscribe((changes) => {
			if (changes.some(({ type }) => type === "remove" || type === "move")) {
				const ids = this.withoutNested([...this.selected])
				if (ids.length < this.selected.size) {
					this.set(ids, true)
				}
			}
		})
	}

	/** In drawing order */
	public get ids(): readonly ComponentId[] {
		const ids: ComponentId[] = []
		const collect = (components: readonly Component[]) => {
			for (const { id, members } of components) {
				if (this.selected.has(id)) ids.push(id)
				else if (members) collect(members)
			}
		}
		if (this.selected.size > 0) collect(this.document.components)
		return ids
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
		this.selected = new Set(this.withoutNested([...ids]))
		if (!keepsReference || this.referenceId === null || !this.selected.has(this.referenceId)) {
			this.referenceId = null
		}
		this.notify()
	}

	/** Something in a selected group is selected instead of the group */
	public add(ids: Iterable<ComponentId>) {
		const added = [...ids]
		const groups = new Set(added.flatMap((id) => this.groupsAround(id)))
		this.set([...[...this.selected].filter((id) => !groups.has(id)), ...added], true)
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

	private withoutNested(ids: readonly ComponentId[]): ComponentId[] {
		const all = new Set(ids)
		return ids.filter((id) => this.document.has(id) && !this.groupsAround(id).some((group) => all.has(group)))
	}

	private groupsAround(id: ComponentId): ComponentId[] {
		const parent = this.document.parentOf(id)
		return parent === null ? [] : [parent, ...this.groupsAround(parent)]
	}
}
