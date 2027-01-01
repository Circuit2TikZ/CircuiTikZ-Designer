// The drawing order of components in the circuit or in their group: the last one is in front

import type { ComponentId } from "../model/component.ts"
import type { CircuitDocument } from "../state/circuitDocument.ts"

type Direction = 1 | -1

/** One step to the front (1) or back (-1). Components that are already there stay, and keep others behind them. */
export function moveOneStep(document: CircuitDocument, ids: readonly ComponentId[], direction: Direction) {
	forEachParent(document, ids, (parent, inOrder, count) => {
		let occupied = direction === 1 ? count : -1
		for (const id of direction === 1 ? inOrder.toReversed() : inOrder) {
			const { index } = document.placeOf(id)
			occupied = index === occupied - direction ? index : index + direction
			document.move(id, { parent, index: occupied })
		}
	})
}

/** In front of all others, in their current order */
export function bringToFront(document: CircuitDocument, ids: readonly ComponentId[]) {
	forEachParent(document, ids, (parent, inOrder, count) => {
		for (const id of inOrder) {
			document.move(id, { parent, index: count - 1 })
		}
	})
}

/** Behind all others, in their current order */
export function sendToBack(document: CircuitDocument, ids: readonly ComponentId[]) {
	forEachParent(document, ids, (parent, inOrder) => {
		for (const id of inOrder.toReversed()) {
			document.move(id, { parent, index: 0 })
		}
	})
}

/**
 * Puts a component in front of another one in the same group, or behind it
 *
 * @param side in front of it (1) or behind it (-1)
 */
export function moveBeside(document: CircuitDocument, id: ComponentId, other: ComponentId, side: Direction) {
	const from = document.placeOf(id)
	const to = document.placeOf(other)
	if (id === other || from.parent !== to.parent) return
	// where the other one is after this one is taken out
	const index = to.index - (from.index < to.index ? 1 : 0)
	document.move(id, { parent: from.parent, index: side === 1 ? index + 1 : index })
}

/** Members of a group are only moved inside of it */
function forEachParent(
	document: CircuitDocument,
	ids: readonly ComponentId[],
	action: (parent: ComponentId | null, inOrder: readonly ComponentId[], count: number) => void
) {
	document.batch(() => {
		for (const parent of new Set(ids.map((id) => document.parentOf(id)))) {
			const all = parent === null ? document.components : document.get(parent).members!
			const inOrder = all.map(({ id }) => id).filter((id) => ids.includes(id))
			action(parent, inOrder, all.length)
		}
	})
}
