/** Only in memory: an undo step finds the component with it again. It isn't saved. */
export type ComponentId = number

/**
 * A component of the circuit: plain data, close to what is saved. It is never changed, a change makes a new object (see
 * `CircuitDocument`). So whoever keeps an old one, e.g. undo, still has the old state, and `===` tells if something
 * changed.
 */
export interface Component {
	readonly id: ComponentId
	/** Which functions belong to it, see `kinds/` */
	readonly kind: string
	/** Fields of the save file that this version doesn't use, e.g. from a newer one. They are saved again. */
	readonly unknown: Readonly<Record<string, unknown>>
	/** The components of a group, in drawing order */
	readonly members?: readonly Component[]
}

let lastId = 0

export const createId = (): ComponentId => ++lastId

/** A copy with IDs of its own, also for its members, e.g. to paste it */
export function withNewIds<C extends Component>(component: C): C {
	return {
		...component,
		id: createId(),
		...(component.members && { members: component.members.map(withNewIds) }),
	}
}
