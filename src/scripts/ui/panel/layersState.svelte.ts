import { SvelteSet } from "svelte/reactivity"
import type { App } from "../../commands/app"
import { moveBeside } from "../../commands/order"
import type { Component, ComponentId } from "../../model/component"

/** Makes the components and the selection visible to the list of layers, only while it is shown */
export class LayersState {
	public components = $state.raw<readonly Component[]>([])
	public selected = $state.raw<ReadonlySet<ComponentId>>(new Set())
	/** What will be selected after the selection box that is drawn at the moment, otherwise null */
	public planned = $state.raw<ReadonlySet<ComponentId> | null>(null)
	public readonly openGroups = new SvelteSet<ComponentId>()
	/** The layer that is dragged, and where it would go */
	public dragged = $state<ComponentId | null>(null)
	public target = $state<{ id: ComponentId; side: 1 | -1 } | null>(null)

	/** @param onSelect e.g. to keep the list open, whatever is selected with it */
	constructor(
		private readonly app: App,
		private readonly onSelect: () => void
	) {}

	/** @returns a function that ends it */
	public follow(): () => void {
		const { document, selection } = this.app.editor
		const showComponents = () => (this.components = [...document.components])
		const showSelection = () => (this.selected = new Set(selection.ids))
		showComponents()
		const showPlan = () => (this.planned = selection.planned)
		showSelection()
		showPlan()
		const ends = [
			document.subscribe(showComponents),
			selection.subscribe(showSelection),
			selection.subscribePlan(showPlan),
		]
		return () => ends.forEach((end) => end())
	}

	public select(id: ComponentId, isMore: boolean) {
		const { editor, toolbox, selectTool } = this.app
		const { selection } = editor
		this.onSelect()
		toolbox.switchTo(selectTool)
		if (!isMore) selection.set([id])
		else if (selection.has(id)) selection.remove([id])
		else selection.add([id])
	}

	private hovered: ComponentId | null = null

	/** Marks the component of the layer with the mouse on the canvas */
	public enter(id: ComponentId) {
		this.hovered = id
		this.app.selectTool.hoverComponent(id)
	}

	/** Does nothing if the mouse is on another layer already */
	public leave(id: ComponentId) {
		if (this.hovered !== id) return
		this.hovered = null
		this.app.selectTool.hoverComponent(null)
	}

	/** @returns whether the dragged layer can be dropped beside this one: only in the same group */
	public dragOver(id: ComponentId, side: 1 | -1): boolean {
		const { document } = this.app.editor
		const { dragged } = this
		const isPossible =
			dragged !== null && document.has(dragged) && document.parentOf(dragged) === document.parentOf(id)
		this.target = isPossible && dragged !== id ? { id, side } : null
		return isPossible
	}

	public drop() {
		const { dragged, target } = this
		const { editor } = this.app
		const { document } = editor
		if (dragged !== null && target && document.has(dragged) && document.has(target.id)) {
			editor.step(() => moveBeside(document, dragged, target.id, target.side))
		}
		this.endDrag()
	}

	public endDrag() {
		this.dragged = null
		this.target = null
	}
}
