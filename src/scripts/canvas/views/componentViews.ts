import type { Component, ComponentId } from "../../model/component"
import type { AnyComponent } from "../../model/kinds/components"
import type { Change } from "../../state/changes"
import type { Canvas } from "../canvas"
import { setBaseFontSize } from "../textHelper"
import type { ComponentView } from "./componentView"
import { showComponent } from "./createView"

/**
 * What is on the canvas: one view for each component of the document. It follows the document, no matter who changed it,
 * so undo needs no code of its own here. A component that is being placed isn't in the document, and not here.
 */
export class ComponentViews {
	private readonly views = new Map<ComponentId, ComponentView>()

	constructor(private readonly canvas: Canvas) {
		canvas.editor.document.subscribe((changes) => this.follow(changes))
	}

	/** In drawing order, without the ones in groups */
	public get all(): ComponentView[] {
		return this.canvas.editor.document.components.map(({ id }) => this.views.get(id))
	}

	public get(id: ComponentId | null): ComponentView | null {
		return this.views.get(id) ?? null
	}

	/** In drawing order */
	public get selected(): ComponentView[] {
		return this.getAll(this.canvas.editor.selection.ids)
	}

	/** Marks what is selected. It can change before the document tells about a new component, which has no view then. */
	public showSelection() {
		// also the ones in groups
		for (const view of this.views.values()) {
			view.viewSelected(view.isSelected)
		}
	}

	public getAll(ids: readonly ComponentId[]): ComponentView[] {
		return ids.map((id) => this.views.get(id))
	}

	/** Adds the component of a view to the document, at the top */
	public add(view: ComponentView) {
		this.register(view)
		this.canvas.editor.document.add(view.data)
	}

	/** Removes a component from the circuit, or one that isn't placed yet from the canvas */
	public remove(view: ComponentView) {
		const { document } = this.canvas.editor
		const { id } = view.data
		if (document.has(id)) {
			document.remove(id)
		} else if (view.visualization.node.isConnected) {
			view.remove()
		}
	}

	/** The component of the view has to be added to the document right after that */
	public register(view: ComponentView) {
		this.views.set(view.data.id, view)
	}

	/** For a component that could not be drawn, with its members */
	public discard({ id, members }: Component) {
		members?.forEach((member) => this.discard(member))
		this.views.get(id)?.remove()
		this.views.delete(id)
	}

	private follow(changes: readonly Change[]) {
		const { document } = this.canvas.editor
		const updated = new Set<ComponentId>()
		/** The groups (or null for the circuit) whose members or their order changed */
		const parents = new Set<ComponentId | null>()
		const removed: Component[] = []
		let hasNewSettings = false
		for (const change of changes) {
			switch (change.type) {
				case "setting":
					hasNewSettings = true
					break
				case "update":
					updated.add(change.id)
					break
				case "move":
					parents.add(change.from.parent).add(change.to.parent)
					break
				case "add":
					parents.add(change.place.parent)
					addGroups(change.component, parents)
					break
				case "remove":
					parents.add(change.place.parent)
					removed.push(change.component)
			}
		}

		// All changes are already in the document, so their order doesn't matter here: only what it has now is shown
		if (hasNewSettings) {
			// first, new components are drawn with them
			setBaseFontSize(document.settings.baseFontSize)
			for (const id of this.views.keys()) {
				updated.add(id)
			}
		}
		for (const parent of parents) {
			if (parent === null || document.has(parent)) {
				this.arrange(parent, parents)
			}
		}
		// after the members that stay were moved out of them
		removed.forEach((component) => this.removeMissing(component))

		const groups = new Set<ComponentId>()
		for (const id of updated) {
			if (document.has(id) && !document.get(id).members) {
				this.views.get(id).show(document.get(id))
			}
		}
		for (const changed of [...updated, ...parents]) {
			for (let id = changed; id !== null && document.has(id); id = document.parentOf(id)) {
				if (document.get(id).members) {
					groups.add(id)
				}
			}
		}
		// the inner ones first, the size of the others depends on them
		const depth = (id: ComponentId | null): number => (id === null ? 0 : 1 + depth(document.parentOf(id)))
		for (const id of [...groups].sort((a, b) => depth(b) - depth(a))) {
			this.views.get(id).show(document.get(id))
		}
	}

	/** Puts the elements of a group, or of the whole circuit, into it and in their order. Creates what is missing. */
	private arrange(parent: ComponentId | null, parents: Set<ComponentId | null>) {
		const { document } = this.canvas.editor
		const container = parent === null ? this.canvas.components.node : this.views.get(parent).visualization.node
		const nodes = (parent === null ? document.components : document.get(parent).members).map((component) => {
			if (!this.views.has(component.id)) {
				showComponent(this.canvas, component as AnyComponent)
				addGroups(component, parents)
			}
			const view = this.views.get(component.id)
			const { node } = view.visualization
			if (node.parentNode !== container) {
				container.append(node)
				view.viewSelected(false)
			}
			return node
		})
		const all = new Set<Node>(nodes)
		const current = [...container.children].filter((node) => all.has(node))
		const first = nodes.findIndex((node, i) => node !== current[i])
		for (let i = first; i >= 0 && i < nodes.length; i++) {
			if (i === 0) {
				current[0].before(nodes[0])
			} else {
				nodes[i - 1].after(nodes[i])
			}
		}
	}

	private removeMissing({ id, members }: Component) {
		members?.forEach((member) => this.removeMissing(member))
		if (!this.canvas.editor.document.has(id)) {
			this.views.get(id)?.remove()
			this.views.delete(id)
		}
	}
}

/** Adds the IDs of a new group and the groups in it: their members have to be put into them */
function addGroups({ id, members }: Component, ids: Set<ComponentId | null>) {
	if (members) {
		ids.add(id)
		members.forEach((member) => addGroups(member, ids))
	}
}
