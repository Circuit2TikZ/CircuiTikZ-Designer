// The drawing order of selected components: the last one is in front

import type { ComponentId } from "../model/component.ts"
import type { CircuitDocument } from "../state/circuitDocument.ts"

type Direction = 1 | -1

/** One step to the front (1) or back (-1). Components that are already there stay, and keep others behind them. */
export function moveOneStep(document: CircuitDocument, ids: readonly ComponentId[], direction: Direction) {
	document.batch(() => {
		const selected = inOrder(document, ids)
		let occupied = direction === 1 ? document.components.length : -1
		for (const id of direction === 1 ? selected.reverse() : selected) {
			const { index } = document.placeOf(id)
			occupied = index === occupied - direction ? index : index + direction
			document.move(id, { parent: null, index: occupied })
		}
	})
}

/** In front of all others, in their current order */
export function bringToFront(document: CircuitDocument, ids: readonly ComponentId[]) {
	document.batch(() => {
		for (const id of inOrder(document, ids)) {
			document.move(id, { parent: null, index: document.components.length - 1 })
		}
	})
}

/** Behind all others, in their current order */
export function sendToBack(document: CircuitDocument, ids: readonly ComponentId[]) {
	document.batch(() => {
		for (const id of inOrder(document, ids).reverse()) {
			document.move(id, { parent: null, index: 0 })
		}
	})
}

const inOrder = (document: CircuitDocument, ids: readonly ComponentId[]) =>
	document.components.map(({ id }) => id).filter((id) => ids.includes(id))
