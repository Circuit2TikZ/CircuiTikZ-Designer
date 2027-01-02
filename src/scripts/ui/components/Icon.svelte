<script lang="ts">
	let { name, size = 24, isTurned = false }: { name: string; size?: number; isTurned?: boolean } = $props()
</script>

{#if name === "open_ends"}
	<!-- the font has none: the two ends of an open circuit -->
	<svg class="shrink-0" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
		<g fill="none" stroke="currentColor" stroke-width="2">
			<circle cx="4.5" cy="12" r="2.5" />
			<circle cx="19.5" cy="12" r="2.5" />
		</g>
	</svg>
{:else}
	<span class={["icon shrink-0", isTurned && "rotate-90"]} style:font-size="{size}px" aria-hidden="true">{name}</span>
{/if}
