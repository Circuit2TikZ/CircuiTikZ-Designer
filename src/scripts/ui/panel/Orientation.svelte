<script lang="ts">
	import IconButton from "../components/IconButton.svelte"
	import Row from "./inputs/Row.svelte"
	import type { RowOf } from "./inputs/input"
	import type { PanelState } from "./panelState.svelte"

	/** How the symbol is on its path: a toggle button for each way to mirror it */
	let { panel }: { panel: PanelState } = $props()

	const buttons = [
		{ id: "orientation:mirror", name: "Mirror", icon: "flip", isTurned: true, what: "swap its two sides" },
		{ id: "orientation:invert", name: "Invert", icon: "flip", isTurned: false, what: "swap its start and end" },
	]
	const offered = $derived(
		buttons.flatMap((button) => {
			const row = panel.rows.find(({ rows }) => rows[0].id === button.id)
			return row ? [{ ...button, row, isOn: (row.rows as RowOf<"switch">[]).every(({ value }) => value) }] : []
		})
	)
</script>

<Row label="Orientation">
	<div class="grid w-full auto-cols-fr grid-flow-col gap-1" role="group" aria-label="Orientation">
		{#each offered as { name, icon, isTurned, what, row, isOn } (name)}
			<IconButton
				label="{name}: {what}"
				{icon}
				{isTurned}
				size="sm"
				class={["min-w-0 border px-0!", isOn ? "border-primary" : "border-input bg-background"].join(" ")}
				pressed={isOn}
				onclick={() => {
					panel.change(row, (each) => (each as RowOf<"switch">).set(!isOn))
					panel.finish()
				}}>
				{name}
			</IconButton>
		{/each}
	</div>
</Row>
