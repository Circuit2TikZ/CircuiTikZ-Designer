import type { Component, ComponentId } from "../model/component.ts"
import type { CircuitDocument } from "./circuitDocument.ts"

/** What a click or a box does with the selection */
export type SelectionMode = "replace" | "add" | "remove"

/** Which components are selected, also in groups. Never a group together with something in it: that is selected with it. */
export class Selection {
	private selected: ReadonlySet<ComponentId> = new Set()
	private referenceId: ComponentId | null = null
	/** What will be selected when the action ends that is going on, e.g. a box. Null if there is none. */
	private plannedIds: ReadonlySet<ComponentId> | null = null
	private readonly listeners = new Set<() => void>()
	private readonly planListeners = new Set<() => void>()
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
		this.set(this.after("add", ids), true)
	}

	public remove(ids: Iterable<ComponentId>) {
		this.set(this.after("remove", ids), true)
	}

	/** What is selected after an action with these components */
	private after(mode: SelectionMode, ids: Iterable<ComponentId>): ComponentId[] {
		const changed = new Set(ids)
		if (mode === "replace") return [...changed]
		if (mode === "remove") return [...this.selected].filter((id) => !changed.has(id))
		const groups = new Set([...changed].flatMap((id) => this.groupsAround(id)))
		return [...[...this.selected].filter((id) => !groups.has(id)), ...changed]
	}

	public get planned(): ReadonlySet<ComponentId> | null {
		return this.plannedIds
	}

	/** Shows what an action would select, without doing it */
	public plan(mode: SelectionMode, ids: Iterable<ComponentId>): ReadonlySet<ComponentId> {
		const planned = new Set(this.withoutNested(this.after(mode, ids)))
		const before = this.plannedIds
		this.plannedIds = planned
		// not for each step of the mouse
		if (before?.size !== planned.size || [...planned].some((id) => !before.has(id))) this.notifyPlan()
		return planned
	}

	public endPlan() {
		if (!this.plannedIds) return
		this.plannedIds = null
		this.notifyPlan()
	}

	/** @returns a function that ends it */
	public subscribePlan(listener: () => void): () => void {
		this.planListeners.add(listener)
		return () => this.planListeners.delete(listener)
	}

	private notifyPlan() {
		this.planListeners.forEach((listener) => listener())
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
