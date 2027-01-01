import { CircuitDocument } from "../state/circuitDocument.ts"
import { History } from "../state/history.ts"
import { Selection } from "../state/selection.ts"

/** Everything that belongs to one open circuit. It doesn't know the page, so a test can create its own. */
export class Editor {
	public readonly document = new CircuitDocument()
	public readonly selection = new Selection(this.document)
	public readonly history = new History(this.document, this.selection)
}
