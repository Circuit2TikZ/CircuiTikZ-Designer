<script lang="ts">
	import type { App } from "../../commands/app"
	import { bringToFront, moveOneStep, sendToBack } from "../../commands/order"
	import IconRow from "./inputs/IconRow.svelte"
	import type { PanelState } from "./panelState.svelte"

	/** Moves what is selected in the list of layers. Each click is one undo step. Also there without a selection, but disabled. */
	let { app, panel }: { app: App; panel: PanelState } = $props()
	const { editor } = $derived(app)
	const { document } = $derived(editor)
	const ids = $derived(panel.selected.map(({ id }) => id))
	const button = (label: string, icon: string, action: () => void) => ({
		label,
		icon,
		disabled: ids.length === 0,
		run: () => editor.step(action),
	})

	const ordering = $derived([
		button("To the front", "vertical_align_top", () => bringToFront(document, ids)),
		button("One step forward", "arrow_upward", () => moveOneStep(document, ids, 1)),
		button("One step backward", "arrow_downward", () => moveOneStep(document, ids, -1)),
		button("To the back", "vertical_align_bottom", () => sendToBack(document, ids)),
	])
</script>

<IconRow label="Order" buttons={ordering} />
