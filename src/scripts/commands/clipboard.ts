import { keepLook } from "../ctikz/keepLook.ts"
import { countChangedByConvention } from "../ctikz/voltageConvention.ts"
import type { Editor } from "../editor/editor.ts"
import { middleOfBox } from "../model/geometry/points.ts"
import type { Defaults } from "../model/globalDefaults.ts"
import { type AnyComponent, writeComponent } from "../model/kinds/components.ts"
import { add, sub, type Vector } from "../model/values.ts"
import { convertSaveFile } from "../save/convertSaveFile.ts"
import type { SavedComponent } from "../save/saveFile.ts"
import { currentSaveVersion, isNewerSaveVersion } from "../save/saveVersion.ts"
import { removeNames } from "../save/uniqueNames.ts"
import { boundsOf, moveBy } from "./arrange.ts"
import { addSaved } from "./load.ts"

/** What was copied. Other browser tabs get it, too, where another version of the app can be open. */
export interface ClipboardContent {
	version: number
	components: SavedComponent[]
	/** The middle of the components */
	selectionPos: Vector
	/** The global defaults of the circuit it is from, missing in older versions: CircuiTikZ's */
	defaults?: Defaults
}

/** How far a copy is from the original */
const OFFSET = { x: 20, y: 20 }

export class Clipboard {
	private content: ClipboardContent | null = null
	/** Tells the other tabs */
	private readonly send: (content: ClipboardContent) => void

	constructor(send: (content: ClipboardContent) => void = () => {}) {
		this.send = send
	}

	/** Takes over what was copied in another tab */
	public receive(content: ClipboardContent) {
		if (!isNewerSaveVersion(content.version)) {
			this.content = convertSaveFile(content)
		}
	}

	/** Copies what is selected */
	public copy(editor: Editor) {
		const { document, selection } = editor
		if (selection.size === 0) return
		this.content = {
			version: currentSaveVersion,
			components: selection.ids.map((id) => {
				const saved = writeComponent(document.get(id) as AnyComponent)
				removeNames(saved)
				return saved as unknown as SavedComponent
			}),
			selectionPos: middleOfBox(boundsOf(editor, selection.ids)),
			defaults: structuredClone(document.settings.defaults),
		}
		this.send(this.content)
	}

	/**
	 * Adds what was copied and selects it
	 *
	 * @returns a warning for the user, if there is one
	 */
	public paste(editor: Editor): string | null {
		if (!this.content) return null
		const { selection, document } = editor
		// From another tab with other global defaults: the components keep their look. What they can't keep
		// (`voltage dir`) is the one of this circuit.
		const source = this.content.defaults ?? {}
		const target = document.settings.defaults
		const { components, notKept } = keepLook(this.content.components, source, target)
		const ids = addSaved(editor, components).map(({ id }) => id)
		selection.set(ids)
		if (ids.length > 0) {
			const middle = middleOfBox(boundsOf(editor, ids))
			moveBy(editor, ids, sub(add(this.content.selectionPos, OFFSET), middle))
		}
		return notKept.includes("voltage dir") ? warningAboutConvention(components, source, target) : null
	}
}

/** Voltages and currents can point the other way with the voltage convention of this project */
function warningAboutConvention(components: SavedComponent[], source: Defaults, target: Defaults): string | null {
	const [from, to] = [source, target].map((defaults) => String(defaults["voltage dir"] ?? "noold"))
	const count = countChangedByConvention(components, from, to, target["voltage"] as string)
	return count === 0 ? null : (
			`The voltage or current of ${count === 1 ? "a pasted component" : `${count} pasted components`} is drawn ` +
				`differently here: this project uses another voltage convention (${to} instead of ${from}). ` +
				"Check the directions and signs."
		)
}
