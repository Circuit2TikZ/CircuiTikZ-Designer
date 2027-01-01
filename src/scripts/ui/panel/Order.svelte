<script lang="ts">
	import type { App } from "../../commands/app"
	import { align, distribute } from "../../commands/arrange"
	import { canGroup, group, ungroup } from "../../commands/group"
	import { bringToFront, moveOneStep, sendToBack } from "../../commands/order"
	import { Button } from "../components/button"
	import Icon from "../components/Icon.svelte"
	import IconRow from "./inputs/IconRow.svelte"
	import Row from "./inputs/Row.svelte"
	import type { PanelState } from "./panelState.svelte"

	/** What a component is in front of, and how several are placed to each other. Each click is one undo step. */
	let { app, panel }: { app: App; panel: PanelState } = $props()
	const { editor } = $derived(app)
	const { document } = $derived(editor)
	const ids = $derived(panel.selected.map(({ id }) => id))
	const areGroups = $derived(panel.selected.every(({ kind }) => kind === "group"))
	const button = (label: string, icon: string, action: () => void) => ({
		label,
		icon,
		run: () => editor.step(action),
	})

	const ordering = [
		button("To the front", "vertical_align_top", () => bringToFront(document, ids)),
		button("One step forward", "arrow_upward", () => moveOneStep(document, ids, 1)),
		button("One step backward", "arrow_downward", () => moveOneStep(document, ids, -1)),
		button("To the back", "vertical_align_bottom", () => sendToBack(document, ids)),
	]
	const aligning = [
		button("Align left", "align_horizontal_left", () => align(editor, ids, "start", "x")),
		button("Align centers horizontally", "align_horizontal_center", () => align(editor, ids, "middle", "x")),
		button("Align right", "align_horizontal_right", () => align(editor, ids, "end", "x")),
		button("Align top", "align_vertical_top", () => align(editor, ids, "start", "y")),
		button("Align centers vertically", "align_vertical_center", () => align(editor, ids, "middle", "y")),
		button("Align bottom", "align_vertical_bottom", () => align(editor, ids, "end", "y")),
	]
	const spacing = (label: string, icon: string, what: "middles" | "spaces", axis: "x" | "y") =>
		button(label, icon, () => distribute(editor, ids, what, axis))
	const distributing = [
		spacing("Same distance of the centers, horizontally", "horizontal_distribute", "middles", "x"),
		spacing("Same space between, horizontally", "align_justify_space_even", "spaces", "x"),
		spacing("Same distance of the centers, vertically", "vertical_distribute", "middles", "y"),
		spacing("Same space between, vertically", "align_space_even", "spaces", "y"),
	]
	const grouping = $derived([
		...(canGroup(editor, ids) ? [button("Group", "group_work", () => group(editor, ids))] : []),
		...(areGroups ? [button("Ungroup", "ungroup", () => ungroup(editor, ids))] : []),
	])
</script>

{#if ids.length > 1}
	<IconRow label="Align" buttons={aligning} />
	<IconRow label="Distribute" buttons={distributing} />
{/if}
<IconRow label="Order" buttons={ordering} />
{#if grouping.length > 0}
	<Row label="Group">
		{#each grouping as { label, icon, run } (label)}
			<Button variant="outline" size="sm" class="bg-background min-w-0 flex-1 shrink px-1" onclick={run}>
				<Icon name={icon} size={18} />{label}
			</Button>
		{/each}
	</Row>
{/if}
