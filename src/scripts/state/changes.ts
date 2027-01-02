import type { Component, ComponentId } from "../model/component.ts"

/** Where a component is: in a group or directly in the circuit (null), and its number in the drawing order there */
export interface Place {
	readonly parent: ComponentId | null
	readonly index: number
}

/**
 * One change of the document. It has everything to take it back, and only that: undo doesn't need to know which command
 * it came from.
 */
export type Change =
	| {
			readonly type: "update"
			readonly id: ComponentId
			readonly field: string
			readonly before: unknown
			readonly after: unknown
	  }
	| { readonly type: "setting"; readonly field: string; readonly before: unknown; readonly after: unknown }
	| { readonly type: "add" | "remove"; readonly component: Component; readonly place: Place }
	| { readonly type: "move"; readonly id: ComponentId; readonly from: Place; readonly to: Place }

/** The change that takes another one back */
export function reverse(change: Change): Change {
	switch (change.type) {
		case "update":
		case "setting":
			return { ...change, before: change.after, after: change.before }
		case "add":
			return { ...change, type: "remove" }
		case "remove":
			return { ...change, type: "add" }
		case "move":
			return { ...change, from: change.to, to: change.from }
	}
}

/** The changes that take all of these back */
export const reverseAll = (changes: readonly Change[]): Change[] => changes.map(reverse).reverse()

/** Whether two values of a field are the same, also if they are different objects */
function isSame(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) {
		return true
	}
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
		return false
	}
	const [keysA, keysB] = [Object.keys(a), Object.keys(b)]
	return (
		keysA.length === keysB.length &&
		Array.isArray(a) === Array.isArray(b) &&
		keysA.every((key) => Object.hasOwn(b, key) && isSame(a[key as keyof typeof a], b[key as keyof typeof b]))
	)
}

const isNothing = (change: Change): boolean =>
	(change.type === "update" || change.type === "setting") && isSame(change.before, change.after)

/** Collects the changes of one step. A drag changes the same field many times, that is only one change here. */
export class ChangeRecorder {
	private changes: Change[] = []
	/** Where the change of a field is in `changes` */
	private fields = new Map<string, number>()

	public add(change: Change) {
		if (change.type === "update" || change.type === "setting") {
			const key = `${change.type === "update" ? change.id : ""}/${change.field}`
			const index = this.fields.get(key)
			if (index !== undefined) {
				this.changes[index] = { ...change, before: (this.changes[index] as typeof change).before }
				return
			}
			this.fields.set(key, this.changes.length)
		} else if (change.type !== "move") {
			// An added or removed component has its fields as they are now: what changes later must not get in front of it
			this.fields.clear()
		}
		this.changes.push(change)
	}

	/** The changes since the last call, without the ones that changed nothing in the end */
	public take(): Change[] {
		const changes = this.changes.filter((change) => !isNothing(change))
		this.changes = []
		this.fields.clear()
		return changes
	}
}
