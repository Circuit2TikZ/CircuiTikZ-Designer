import { keepLook } from "../ctikz/keepLook.ts"
import { countChangedByConvention } from "../ctikz/voltageConvention.ts"
import type { Editor } from "../editor/editor.ts"
import { importFromJSON } from "../import/jsonImporter.ts"
import type { ComponentId } from "../model/component.ts"
import { type Defaults, readDefaults } from "../model/globalDefaults.ts"
import { type AnyComponent, writeComponent } from "../model/kinds/components.ts"
import { namesOf } from "../model/names.ts"
import type { SavedComponent } from "../save/saveFile.ts"
import { currentSaveVersion } from "../save/saveVersion.ts"
import { makeNamesUnique } from "../save/uniqueNames.ts"
import { addSaved } from "./load.ts"

/** What was copied. It can also come from another version of the app, through the clipboard of the system. */
export interface ClipboardContent {
	version: number
	components: SavedComponent[]
	/** The global defaults of the circuit it is from, missing in older versions: CircuiTikZ's */
	defaults?: Defaults
}

export class Clipboard {
	private content: ClipboardContent | null = null

	/** What was copied last, as JSON */
	public get json(): string {
		return JSON.stringify(this.content)
	}

	/**
	 * Takes over what was copied somewhere else. It is checked like a save file, because any program can write it.
	 *
	 * @returns why it can't be read, null if it can
	 */
	public receive(json: string): string | null {
		const { success, components, defaults, diagnostics } = importFromJSON(json)
		if (!success) return diagnostics[0].message
		this.content = {
			version: currentSaveVersion,
			components,
			defaults: readDefaults(defaults),
		}
		return null
	}

	/** Copies what is selected */
	public copy(editor: Editor) {
		const { document, selection } = editor
		if (selection.size === 0) return
		this.content = {
			version: currentSaveVersion,
			components: selection.ids.map(
				(id) => writeComponent(document.get(id) as AnyComponent) as unknown as SavedComponent
			),
			defaults: structuredClone(document.settings.defaults),
		}
	}

	/** Adds what was copied where it was. Names that are taken get a number. @returns the new components, and a warning for the user if there is one */
	public paste(editor: Editor): { ids: ComponentId[]; warning: string | null } {
		if (!this.content) return { ids: [], warning: null }
		// From another circuit with other global defaults: the components keep their look. What they can't keep
		// (`voltage dir`) is the one of this circuit.
		const source = this.content.defaults ?? {}
		const target = editor.document.settings.defaults
		const { components, notKept } = keepLook(this.content.components, source, target)
		const unique = makeNamesUnique(components, namesOf(editor.document.components))
		return {
			ids: addSaved(editor, unique.components).map(({ id }) => id),
			warning: notKept.includes("voltage dir") ? warningAboutConvention(components, source, target) : null,
		}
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
