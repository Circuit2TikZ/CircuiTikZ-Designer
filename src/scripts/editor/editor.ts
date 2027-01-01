import type { Measure } from "../model/measure.ts"
import { type Surroundings, surroundingsOf } from "../model/surroundings.ts"
import { CircuitDocument } from "../state/circuitDocument.ts"
import { History } from "../state/history.ts"
import { Selection } from "../state/selection.ts"

/** Everything that belongs to one open circuit. It doesn't know the page, so a test can create its own. */
export class Editor {
	public readonly document = new CircuitDocument()
	public readonly selection = new Selection(this.document)
	public readonly history = new History(this.document, this.selection)
	public readonly measure: Measure

	constructor(measure: Measure) {
		this.measure = measure
	}

	/** What the drawing of a component needs besides its own data */
	public get surroundings(): Surroundings {
		return surroundingsOf(this.document.settings, this.measure)
	}

	/** Does something that is one undo step, together with what changed before */
	public step(action: () => void) {
		action()
		this.history.commit()
	}
}
