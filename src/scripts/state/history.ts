import type { Component, ComponentId } from "../model/component.ts"
import { type AnyComponent, writeComponent } from "../model/kinds/components.ts"
import { type Circuit, writeSettings } from "../save/writeCircuit.ts"
import { type Change, reverseAll } from "./changes.ts"
import type { CircuitDocument } from "./circuitDocument.ts"
import type { Selection } from "./selection.ts"

/** What just happened: a new step, or one was undone or redone */
export type HistoryEvent = "step" | "undo" | "redo"

interface Step {
	readonly changes: readonly Change[]
	/** What was selected after it */
	readonly selection: readonly ComponentId[]
}

const isSameComponent = (a: Component, b: Component): boolean =>
	a === b ||
	(a.id === b.id &&
		JSON.stringify(writeComponent(a as AnyComponent)) === JSON.stringify(writeComponent(b as AnyComponent)))

/** Whether two circuits are saved the same: nobody sees a difference in the last digits */
function isSameCircuit(a: Circuit, b: Circuit): boolean {
	return (
		a.components.length === b.components.length &&
		a.components.every((component, i) => isSameComponent(component, b.components[i])) &&
		(a.settings === b.settings || JSON.stringify(writeSettings(a)) === JSON.stringify(writeSettings(b)))
	)
}

/**
 * The undo steps. A step is a list of changes that the document recorded, so a command doesn't need to know how it is
 * undone. It only says when it is finished.
 */
export class History {
	private steps: Step[] = []
	/** How many of the steps are done, the others can be redone */
	private position = 0
	/** The circuit after the last step, null until the first circuit is there */
	private last: Circuit | null = null
	private firstSelection: readonly ComponentId[] = []
	private readonly listeners = new Set<(event: HistoryEvent) => void>()

	private readonly document: CircuitDocument
	private readonly selection: Selection

	constructor(document: CircuitDocument, selection: Selection) {
		this.document = document
		this.selection = selection
	}

	/** The circuit after the last step, without what is going on at the moment. Null until the first circuit is there. */
	public get circuit(): Circuit | null {
		return this.last
	}

	/**
	 * Everything that changed since the last time becomes one step. Nothing happens if the circuit is the same: the step
	 * couldn't be seen, and what was undone could no longer be redone. A new selection alone doesn't count, either.
	 *
	 * The first circuit isn't a step, so it can't be undone.
	 *
	 * @returns whether there is a new step or the first circuit
	 */
	public commit(): boolean {
		const isNew = this.takeStep()
		if (isNew) {
			this.notify("step")
		}
		return isNew
	}

	private takeStep(): boolean {
		const { components, settings } = this.document
		const circuit = { components, settings }
		if (!this.last) {
			this.document.takeChanges()
			this.firstSelection = this.selection.ids
			this.last = circuit
			return true
		}
		if (isSameCircuit(this.last, circuit)) {
			// differences that are too small to be saved wait for the next step
			return false
		}
		this.steps.length = this.position
		this.steps.push({ changes: this.document.takeChanges(), selection: this.selection.ids })
		this.position++
		this.last = circuit
		return true
	}

	/** Takes back what changed since the last step */
	public revert() {
		this.document.replay(reverseAll(this.document.takeChanges()))
	}

	/** @returns whether there was something to undo */
	public undo(): boolean {
		if (this.position === 0) {
			return false
		}
		this.position--
		this.go(reverseAll(this.steps[this.position].changes))
		this.notify("undo")
		return true
	}

	/** @returns whether there was something to redo */
	public redo(): boolean {
		if (this.position === this.steps.length) {
			return false
		}
		this.position++
		this.go(this.steps[this.position - 1].changes)
		this.notify("redo")
		return true
	}

	/** @returns a function that ends it */
	public subscribe(listener: (event: HistoryEvent) => void): () => void {
		this.listeners.add(listener)
		return () => this.listeners.delete(listener)
	}

	private notify(event: HistoryEvent) {
		this.listeners.forEach((listener) => listener(event))
	}

	private go(changes: readonly Change[]) {
		// together, so that nothing is drawn in between
		this.document.batch(() => {
			// what didn't become a step
			this.revert()
			this.document.replay(changes)
		})
		this.selection.set(this.steps[this.position - 1]?.selection ?? this.firstSelection)
		const { components, settings } = this.document
		this.last = { components, settings }
	}
}
