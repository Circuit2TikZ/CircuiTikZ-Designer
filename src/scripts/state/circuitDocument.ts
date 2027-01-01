import type { OptionValue } from "../save/legacyOptions.ts"
import type { Component, ComponentId } from "../model/component.ts"
import { type Change, ChangeRecorder, type Place } from "./changes.ts"

/** What belongs to the circuit, but not to one of its components */
export interface CircuitSettings {
	/** The global defaults: CircuiTikZ keys and their values */
	readonly defaults: Readonly<Record<string, OptionValue>>
	/** The font size of the LaTeX document in pt */
	readonly baseFontSize: 10 | 11 | 12
	/** Settings of the save file that this version doesn't use. They are saved again. */
	readonly unknown: Readonly<Record<string, unknown>>
}

const DEFAULT_SETTINGS: CircuitSettings = { defaults: {}, baseFontSize: 10, unknown: {} }

type Listener = (changes: readonly Change[]) => void

/** The fields that can be changed: the others say which component it is and where */
type Changeable<C extends Component> = Partial<Omit<C, "id" | "kind" | "members">>

/**
 * The circuit: its components and settings. Only the methods of this class change it, and they record every change. So
 * undo has nothing to do with the code that changes something, and no change can be forgotten.
 *
 * The data itself is never changed: a method replaces the component and the groups around it, all others stay the same
 * objects.
 */
export class CircuitDocument {
	private content: readonly Component[] = []
	private circuitSettings: CircuitSettings = DEFAULT_SETTINGS
	/** All components, also the ones in groups */
	private readonly byId = new Map<ComponentId, Component>()
	private readonly parents = new Map<ComponentId, ComponentId | null>()

	private readonly recorder = new ChangeRecorder()
	private readonly listeners = new Set<Listener>()
	/** The changes that the listeners don't know yet, while a batch is running */
	private batched: Change[] | null = null

	/** The components in drawing order, without the ones in groups: those are in the `members` of their group */
	public get components(): readonly Component[] {
		return this.content
	}

	public get settings(): CircuitSettings {
		return this.circuitSettings
	}

	public has(id: ComponentId): boolean {
		return this.byId.has(id)
	}

	public get(id: ComponentId): Component {
		const component = this.byId.get(id)
		if (!component) {
			throw new Error(`There is no component with the ID ${id}`)
		}
		return component
	}

	public placeOf(id: ComponentId): Place {
		const component = this.get(id)
		const parent = this.parents.get(id) ?? null
		return { parent, index: this.childrenOf(parent).indexOf(component) }
	}

	/** Replaces fields of a component. Fields that have the value already don't count as changed. */
	public update<C extends Component>(id: ComponentId, values: Changeable<C>) {
		const component = this.get(id) as Component & Record<string, unknown>
		this.batch(() => {
			for (const [field, after] of Object.entries(values)) {
				const before = component[field]
				if (!Object.is(before, after)) {
					this.change({ type: "update", id, field, before, after })
				}
			}
		})
	}

	/** Replaces settings of the circuit, e.g. its global defaults */
	public updateSettings(values: Partial<CircuitSettings>) {
		this.batch(() => {
			for (const [field, after] of Object.entries(values)) {
				const before = this.circuitSettings[field as keyof CircuitSettings]
				if (!Object.is(before, after)) {
					this.change({ type: "setting", field, before, after })
				}
			}
		})
	}

	/** Adds a component, at the top if no place is given */
	public add(component: Component, place: Place = { parent: null, index: this.content.length }) {
		this.change({ type: "add", component, place })
	}

	/** Removes a component. A group is removed with its members. */
	public remove(id: ComponentId) {
		this.change({ type: "remove", component: this.get(id), place: this.placeOf(id) })
	}

	/** Moves a component in the drawing order, into a group or out of it. The index is the one it has afterwards. */
	public move(id: ComponentId, to: Place) {
		const from = this.placeOf(id)
		if (from.parent !== to.parent || from.index !== to.index) {
			this.change({ type: "move", id, from, to })
		}
	}

	/** Tells the listeners only once, after the action, e.g. when many components are moved together */
	public batch(action: () => void) {
		if (this.batched) {
			action()
			return
		}
		this.batched = []
		try {
			action()
		} finally {
			const changes = this.batched
			this.batched = null
			if (changes.length > 0) {
				this.listeners.forEach((listener) => listener(changes))
			}
		}
	}

	/** The changes since the last call: one undo step. Empty if everything is as it was. */
	public takeChanges(): Change[] {
		return this.recorder.take()
	}

	/** Makes recorded changes again, for undo those of `reverseAll`. They aren't recorded a second time. */
	public replay(changes: readonly Change[]) {
		this.batch(() => changes.forEach((change) => this.apply(change)))
	}

	/** @returns a function that ends it */
	public subscribe(listener: Listener): () => void {
		this.listeners.add(listener)
		return () => this.listeners.delete(listener)
	}

	private change(change: Change) {
		this.batch(() => {
			this.apply(change)
			this.recorder.add(change)
		})
	}

	private apply(change: Change) {
		switch (change.type) {
			case "update":
				this.replace({ ...this.get(change.id), [change.field]: change.after } as Component)
				break
			case "setting":
				this.circuitSettings = { ...this.circuitSettings, [change.field]: change.after }
				break
			case "add":
				this.register(change.component, change.place.parent)
				this.insert(change.component, change.place)
				break
			case "remove":
				this.takeOut(change.component.id)
				this.unregister(change.component)
				break
			case "move": {
				if (change.to.parent !== null && this.isInside(change.to.parent, change.id)) {
					throw new Error("A group can't be moved into itself")
				}
				const component = this.takeOut(change.id)
				this.parents.set(change.id, change.to.parent)
				this.insert(component, change.to)
			}
		}
		this.batched?.push(change)
	}

	private childrenOf(parent: ComponentId | null): readonly Component[] {
		if (parent === null) {
			return this.content
		}
		const { members } = this.get(parent)
		if (!members) {
			throw new Error(`The component with the ID ${parent} isn't a group`)
		}
		return members
	}

	private setChildren(parent: ComponentId | null, children: readonly Component[]) {
		if (parent === null) {
			this.content = children
		} else {
			this.replace({ ...this.get(parent), members: children })
		}
	}

	private replace(component: Component) {
		const { parent, index } = this.placeOf(component.id)
		this.byId.set(component.id, component)
		this.setChildren(parent, this.childrenOf(parent).with(index, component))
	}

	private insert(component: Component, { parent, index }: Place) {
		this.setChildren(parent, this.childrenOf(parent).toSpliced(index, 0, component))
	}

	private takeOut(id: ComponentId): Component {
		const { parent, index } = this.placeOf(id)
		const component = this.get(id)
		this.setChildren(parent, this.childrenOf(parent).toSpliced(index, 1))
		return component
	}

	private register(component: Component, parent: ComponentId | null) {
		if (this.byId.has(component.id)) {
			throw new Error(`There already is a component with the ID ${component.id}`)
		}
		if (parent !== null) {
			// throws an error if it isn't a group, before anything is changed
			this.childrenOf(parent)
		}
		this.byId.set(component.id, component)
		this.parents.set(component.id, parent)
		component.members?.forEach((member) => this.register(member, component.id))
	}

	private unregister(component: Component) {
		this.byId.delete(component.id)
		this.parents.delete(component.id)
		component.members?.forEach((member) => this.unregister(member))
	}

	/** Whether a component is the group or somewhere in it */
	private isInside(id: ComponentId, group: ComponentId): boolean {
		for (let current: ComponentId | null = id; current !== null; current = this.parents.get(current) ?? null) {
			if (current === group) {
				return true
			}
		}
		return false
	}
}
