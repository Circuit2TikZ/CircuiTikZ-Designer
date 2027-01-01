<script lang="ts">
	import IconButton from "../../components/IconButton.svelte"
	import Row from "./Row.svelte"

	interface Props {
		label: string
		buttons: readonly { label: string; icon: string; text?: string; run: () => void }[]
	}
	/** Up to six buttons in one row of the table */
	let { label, buttons }: Props = $props()
</script>

<Row {label}>
	<div class="grid w-full auto-cols-fr grid-flow-col gap-1">
		{#each buttons as { label, icon, text, run } (label)}
			<IconButton
				{label}
				{icon}
				size="sm"
				class="border-input bg-background min-w-0 gap-0.5 border px-0! text-[11px]"
				onclick={run}>
				{text}
			</IconButton>
		{/each}
	</div>
</Row>
