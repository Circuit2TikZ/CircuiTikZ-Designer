import { Editor } from "../editor/editor"
import { componentViews } from "../internal"
import { sizeOfFormula } from "../components/formulas"

/** The open circuit, for the controllers and the views. Will be passed to them when they don't use `internal.ts` any more. */
export const currentEditor = new Editor({
	formula: sizeOfFormula,
	bounds(id) {
		const { x, y, x2, y2 } = componentViews.get(id).bbox
		return { min: { x, y }, max: { x: x2, y: y2 } }
	},
})
