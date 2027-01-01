<script lang="ts">
	import type { App } from "../../commands/app"
	import { titleOf } from "../../model/kinds/components"
	import type { ViewSettings } from "../../state/viewSettings"
	import type { Tooltips } from "../tooltips"
	import ButtonGrid from "./ButtonGrid.svelte"
	import { buttonsFor, type ButtonSection } from "./buttons"
	import type { SharedRow } from "./rows"
	import { INPUTS } from "./inputs/registry"
	import type { PanelState } from "./panelState.svelte"
	import type { Component } from "svelte"
	import type { InputProps } from "./inputs/input"
	import ViewPanel from "./ViewPanel.svelte"

	/** Shows the properties of what is selected, or the settings of the view if nothing is */
	let { app, panel, view, tooltips }: { app: App; panel: PanelState; view: ViewSettings; tooltips: Tooltips } =
		$props()

	const title = $derived(
		panel.selected.length === 0 ? "General settings"
		: panel.selected.length === 1 ? titleOf(panel.selected[0])
		: "Selection"
	)
	const buttons = $derived(buttonsFor(app.editor, panel.selected))
	const isPlacement = ({ category }: SharedRow) => category === "manipulation"
	const inputOf = ({ type }: SharedRow) => INPUTS[type] as Component<InputProps<any>>
	$effect(() => {
		// the elements are new after each selection
		void panel.selected
		tooltips.update()
	})
</script>

{#snippet sections(sections: ButtonSection[])}
	{#each sections as section}<ButtonGrid {...section} />{/each}
{/snippet}

{#snippet inputs(rows: SharedRow[])}
	{#each rows.map((row) => ({ row, Input: inputOf(row) })) as { row, Input }}
		<Input rows={row.rows} change={(valuesOf) => panel.change(row, valuesOf)} finish={() => panel.finish()} />
	{/each}
{/snippet}

<h2 class="align-self-center text-center mb-0 p-2 unselectable" id="propertiesTitle">{title}</h2>
<hr class="m-0" />
<div class="d-flex flex-column w-100 px-3 fs-5" id="properties-content">
	<div class={["pt-2", panel.selected.length > 0 && "d-none"]} id="view-properties">
		<ViewPanel {app} {view} />
	</div>
	<div
		class={["container-fluid w-100 gap-3 m-0 px-0", panel.selected.length === 0 && "d-none"]}
		id="propertiesEntries">
		<!-- New elements for each selection: nothing that was typed, or a problem with it, is left from the last one -->
		{#key panel.selected}
			{@render sections(buttons.top)}
			{@render inputs(panel.rows.filter(isPlacement))}
			{@render sections(buttons.ordering)}
			{@render inputs(panel.rows.filter((row) => !isPlacement(row)))}
		{/key}
	</div>
</div>
