<script lang="ts">
	import type { Snippet } from "svelte"
	import IconButton from "../../components/IconButton.svelte"

	interface Props {
		label: string
		tooltip?: string
		/** Returns to the default. Undefined if the row has none. */
		reset?: () => void
		isSet?: boolean
		children: Snippet
	}
	/** The table of the panel: label, input and reset button have the same columns in each row */
	let { label, tooltip, reset, isSet = false, children }: Props = $props()
</script>

<div class="grid min-h-8 grid-cols-[6.25rem_minmax(0,1fr)_calc(var(--spacing)*6)] items-center gap-x-2" title={tooltip}>
	<span class="text-muted-foreground leading-tight">{label}</span>
	<div class="flex min-w-0 items-center gap-2">{@render children()}</div>
	{#if reset && isSet}
		<IconButton label="{label}: use the default" icon="restart_alt" size="icon-xs" side="left" onclick={reset} />
	{/if}
</div>
