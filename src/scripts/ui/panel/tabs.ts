import type { Category } from "../../model/rows"

/** A part of a tab. Most show the rows of some categories, the others have a component of their own, see Panel.svelte. */
export type Topic = "what" | "orientation" | "style" | "info" | "annotations" | "place" | "layers"

/** Empty for the ones that also have something without a row */
export const CATEGORIES: Record<Topic, readonly Category[]> = {
	what: ["text", "options"],
	orientation: ["orientation"],
	style: ["stroke", "fill"],
	info: ["info"],
	annotations: ["label", "voltage", "current"],
	place: [],
	layers: [],
}

export interface Tab {
	readonly id: string
	readonly name: string
	readonly topics: readonly Topic[]
}

/** Also without a selection */
export const LAYERS: Tab = { id: "layers", name: "Layers", topics: ["layers"] }

/**
 * Component: where it is, what it is and how it looks, also the text of a rectangle. Annotations: what is added to it.
 * Layers: what it is in front of. Nothing there depends on the selection, so the list stays still when it is clicked.
 */
export const TABS: readonly Tab[] = [
	{ id: "component", name: "Component", topics: ["place", "what", "orientation", "style", "info"] },
	{ id: "annotations", name: "Annotations", topics: ["annotations"] },
	LAYERS,
]
