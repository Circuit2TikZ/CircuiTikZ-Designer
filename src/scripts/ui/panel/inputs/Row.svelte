<script lang="ts">
	import type { Snippet } from "svelte"
	import IconButton from "../../components/IconButton.svelte"

	interface Props {
		label: string
		tooltip?: string
		/** Returns to the default. Undefined if the row has none. */
		reset?: () => void
		isSet?: boolean
		/** The input also uses the column of the reset button, which the row doesn't have */
		isWide?: boolean
		/** In a very narrow window, the label is above the input */
		isStacked?: boolean
		children: Snippet
	}
	/** The table of the panel: label, input and reset button have the same columns in each row */
	let { label, tooltip, reset, isSet = false, isWide = false, isStacked = false, children }: Props = $props()
</script>

<div
	class="grid min-h-8 grid-cols-[clamp(6rem,30%,7.5rem)_minmax(0,1fr)_calc(var(--spacing)*6)] items-center gap-x-2"
	title={tooltip}>
	<span class={["text-muted-foreground leading-tight", isStacked && "max-[400px]:col-span-3 max-[400px]:pt-1"]}>
		{label}
	</span>
	<div class={["flex min-w-0 items-center gap-2", isWide && "col-span-2", isStacked && "max-[400px]:col-span-3"]}>
		{@render children()}
	</div>
	{#if reset && isSet}
		<IconButton label="{label}: use the default" icon="restart_alt" size="icon-xs" side="left" onclick={reset} />
	{/if}
</div>
