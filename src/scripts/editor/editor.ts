import { documentOptions } from "../ctikz/nodeDrawing.ts"
import { ctikzsetOf } from "../model/globalDefaults.ts"
import type { Measure } from "../model/measure.ts"
import { type Surroundings, surroundingsOf } from "../model/surroundings.ts"
import { CircuitDocument } from "../state/circuitDocument.ts"
import { History } from "../state/history.ts"
import { Selection } from "../state/selection.ts"
import { Layouts } from "./layouts.ts"

/** Everything that belongs to one open circuit. It doesn't know the page, so a test can create its own. */
export class Editor {
	public readonly document = new CircuitDocument()
	public readonly selection = new Selection(this.document)
	public readonly history = new History(this.document, this.selection)
	public readonly layouts = new Layouts(this.document, () => this.surroundings)
	public readonly measure: Measure

	constructor(measure: Measure) {
		this.measure = measure
		// The drawing code reads the global defaults from a global variable. First, everything that listens draws with them.
		documentOptions.defaults = ""
		this.document.subscribe((changes) => {
			if (changes.some(({ type }) => type === "setting")) {
				documentOptions.defaults = ctikzsetOf(this.document.settings.defaults).join(", ")
			}
		})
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
