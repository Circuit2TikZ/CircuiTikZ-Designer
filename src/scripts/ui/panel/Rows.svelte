<script lang="ts">
	import type { Component } from "svelte"
	import type { InputProps } from "./inputs/input"
	import { INPUTS } from "./inputs/registry"
	import type { PanelState } from "./panelState.svelte"
	import type { SharedRow } from "./rows"

	interface Props {
		panel: PanelState
		rows: readonly SharedRow[]
		/** One heading for everything, instead of the ones in the rows */
		title?: string
	}
	/** The inputs of some rows, with a heading above each section */
	let { panel, rows, title }: Props = $props()

	type Section = { title: string; rows: SharedRow[] }
	const sections = $derived.by(() => {
		const all: Section[] = [{ title: title ?? "", rows: [] }]
		for (const row of rows) {
			if (row.type !== "header") all.at(-1).rows.push(row)
			else if (title === undefined) all.push({ title: row.rows[0].label, rows: [] })
		}
		return all.filter(({ rows }) => rows.length > 0)
	})
	const inputOf = ({ type }: SharedRow) => INPUTS[type as keyof typeof INPUTS] as Component<InputProps<any>>
</script>

{#each sections as { title, rows }}
	<section class="not-first:pt-3" aria-label={title || undefined}>
		{#if title}<h3 class="pb-1 font-semibold">{title}</h3>{/if}
		{#each rows.map((row) => ({ row, Input: inputOf(row) })) as { row, Input }}
			<Input
				rows={row.rows}
				preview={panel.previewOf(row)}
				sizeOf={panel.fontSizesOf(row)}
				showPin={(pin) => panel.showPin(pin)}
				change={(valuesOf) => panel.change(row, valuesOf)}
				finish={() => panel.finish()} />
		{/each}
	</section>
{/each}
