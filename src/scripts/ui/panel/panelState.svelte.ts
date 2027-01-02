import type { App } from "../../commands/app"
import type { ComponentId } from "../../model/component"
import { fontSizeOf } from "../../model/fontSizes"
import type { AnyComponent } from "../../model/kinds/components"
import type { Row } from "../../model/rows"
import type { Change } from "../../state/changes"
import { type Preview, previewOfRow } from "../choicePreviews"
import type { RowOf } from "./inputs/input"
import { isOnlyMoved, rowsOf, type SharedRow, shareRows } from "./rows"

/** What the panel shows: makes the selection and its rows visible to Svelte */
export class PanelState {
	/** What is selected. Only another list if other components are selected, not after a change of them. */
	public selected = $state.raw<readonly AnyComponent[]>([])
	public rows = $state.raw<readonly SharedRow[]>([])
	/** The component if it is the only one, always as it is now, also while it is moved */
	public single = $state.raw<AnyComponent | null>(null)
	/** The components of the rows, with the data that the rows are from */
	private components = new Map<ComponentId, { component: AnyComponent; rows: Row<any>[] }>()

	constructor(private readonly app: App) {
		const { document, selection, history } = app.editor
		document.subscribe((changes) => this.follow(changes))
		selection.subscribe(() => this.select())
		history.subscribe((event) => {
			if (event !== "step") this.select()
		})
	}

	/** Changes all selected components. Nothing happens to the ones for which no new values are returned. */
	public change({ rows }: SharedRow, valuesOf: (row: Row<any>) => Record<string, unknown>) {
		const { editor, toolbox, selectTool } = this.app
		const ids = [...this.components.keys()]
		toolbox.switchTo(selectTool)
		editor.document.batch(() => rows.forEach((row, i) => editor.document.update(ids[i], valuesOf(row))))
	}

	/** What the entries of a choice look like on the first component that has it */
	public previewOf({ type, rows }: SharedRow): Preview | null {
		if (type !== "choice") return null
		const [{ component }] = this.components.values()
		return previewOfRow(this.app.editor, component, rows[0] as RowOf<"choice">)
	}

	/** For the list of font sizes: how large each one is on the canvas without a zoom */
	public fontSizesOf({ rows }: SharedRow): ((key: string) => number) | null {
		if (rows[0].id !== "text:fontsize") return null
		const { baseFontSize } = this.app.editor.document.settings
		return (key) => (fontSizeOf(key, baseFontSize) * 96) / 72.27
	}

	/** Marks a pin of the selected components on the canvas */
	public showPin(pin: string | null) {
		this.app.canvas.showPin(pin)
	}

	/** What was changed is an undo step now */
	public finish() {
		this.app.editor.history.commit()
	}

	private select() {
		const { editor } = this.app
		const selected = editor.selection.ids.map((id) => editor.document.get(id) as AnyComponent)
		const shown = this.selected
		if (selected.length !== shown.length || selected.some(({ id }, i) => id !== shown[i].id)) {
			this.selected = selected
		}
		this.components = new Map(
			selected.map((component) => [component.id, { component, rows: rowsOf(editor, component) }])
		)
		this.single = selected.length === 1 ? selected[0] : null
		this.share()
	}

	private follow(changes: readonly Change[]) {
		const { editor } = this.app
		const hasNewSettings = changes.some(({ type }) => type === "setting")
		const updated = new Set(changes.filter((change) => change.type === "update").map(({ id }) => id))
		let isChanged = false
		for (const [id, shown] of this.components) {
			// what was removed isn't selected any more, which comes next
			if (!editor.document.has(id) || !(hasNewSettings || updated.has(id))) continue
			const component = editor.document.get(id) as AnyComponent
			if (hasNewSettings || !isOnlyMoved(shown.component, component)) {
				shown.rows = rowsOf(editor, component)
				isChanged = true
			}
			shown.component = component
			if (this.single) this.single = component
		}
		if (isChanged) this.share()
	}

	private share() {
		this.rows = shareRows([...this.components.values()].map(({ rows }) => rows))
	}
}
