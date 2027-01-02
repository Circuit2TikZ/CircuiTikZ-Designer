import type { Component, ComponentId } from "../model/component.ts"
import { isLine, symbolOf } from "../model/kinds/components.ts"
import { type NodeSymbol, nodeSymbolKind, type NodeSymbolLayout } from "../model/kinds/nodeSymbol.ts"
import { type PathLine, pathLineKinds } from "../model/kinds/pathLine.ts"
import { type PathSymbol, pathSymbolKind, type PathSymbolLayout } from "../model/kinds/pathSymbol.ts"
import type { PathTexts } from "../model/kinds/pathTexts.ts"
import type { Surroundings } from "../model/surroundings.ts"
import type { CircuitDocument } from "../state/circuitDocument.ts"

/** The components whose drawing takes long to calculate */
export type Drawn = NodeSymbol | PathSymbol | PathLine

interface Entry {
	component: Component
	/** Another object after each change of a setting: the drawings depend on them */
	settings: CircuitDocument["settings"]
	layout: NodeSymbolLayout | PathSymbolLayout | PathTexts
}

/**
 * The last layout of each symbol, for everything that needs one: the canvas, the panel and the check of loaded components.
 * So it is only calculated once, and a new one uses the parts of the last one that didn't change.
 */
export class Layouts {
	private readonly entries = new Map<ComponentId, Entry>()
	private readonly document: CircuitDocument
	private readonly surroundings: () => Surroundings

	constructor(document: CircuitDocument, surroundings: () => Surroundings) {
		this.document = document
		this.surroundings = surroundings
	}

	/** Throws an error if the component can't be drawn */
	public of(component: NodeSymbol): NodeSymbolLayout
	public of(component: PathSymbol): PathSymbolLayout
	public of(component: PathLine): PathTexts
	public of(component: Drawn): Entry["layout"]
	public of(component: Drawn): Entry["layout"] {
		const { settings } = this.document
		const last = this.entries.get(component.id)
		if (last?.component === component && last.settings === settings) {
			return last.layout
		}
		const layout = this.calculate(component, last?.layout)
		this.entries.set(component.id, { component, settings, layout })
		return layout
	}

	/** For a component as it could be, e.g. with another distance of its label. This layout isn't kept. */
	public try(component: NodeSymbol): NodeSymbolLayout
	public try(component: PathSymbol | PathLine): PathSymbolLayout | PathTexts
	public try(component: Drawn): Entry["layout"] {
		return this.calculate(component, this.entries.get(component.id)?.layout)
	}

	/** To be called when the component isn't shown any more */
	public forget(id: ComponentId) {
		this.entries.delete(id)
	}

	/** @param last of the same component, so it is one of the same kind */
	private calculate(component: Drawn, last: Entry["layout"] | undefined): Entry["layout"] {
		if (component.kind === "node") {
			return nodeSymbolKind(symbolOf(component)).layout(component, last as NodeSymbolLayout | undefined)
		}
		if (isLine(component)) {
			return pathLineKinds[component.symbol].layout(component, this.surroundings(), last as PathTexts | undefined)
		}
		const kind = pathSymbolKind(symbolOf(component))
		return kind.layout(component, this.surroundings(), last as PathSymbolLayout | undefined)
	}
}
