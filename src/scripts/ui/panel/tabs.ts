import type { Category } from "../../model/rows"

/** A part of a tab. Most show the rows of some categories, the others have a component of their own, see Panel.svelte. */
export type Topic = "what" | "orientation" | "style" | "info" | "annotations" | "place" | "order" | "layers"

/** Empty for the ones that also have something without a row */
export const CATEGORIES: Record<Topic, readonly Category[]> = {
	what: ["text", "options"],
	orientation: ["orientation"],
	style: ["stroke", "fill"],
	info: ["info"],
	annotations: ["label", "voltage", "current"],
	place: [],
	order: [],
	layers: [],
}

export interface Tab {
	readonly id: string
	readonly name: string
	readonly topics: readonly Topic[]
}

/**
 * Component: what it is and how it looks, also the text of a rectangle. Annotations: what is added to it. Arrange: where
 * it is (x, y) and what it is in front of (z).
 */
export const TABS: readonly Tab[] = [
	{ id: "component", name: "Component", topics: ["what", "orientation", "style", "info"] },
	{ id: "annotations", name: "Annotations", topics: ["annotations"] },
	{ id: "arrange", name: "Arrange", topics: ["place", "order", "layers"] },
]
