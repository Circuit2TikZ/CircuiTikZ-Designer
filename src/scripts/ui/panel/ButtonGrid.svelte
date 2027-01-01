<script lang="ts">
	import type { ButtonSection } from "./buttons"
	import Header from "./inputs/Header.svelte"
	import { tooltipOf } from "./inputs/input"

	let { title, columns, buttons }: ButtonSection = $props()
</script>

{#if title}<Header label={title} />{/if}
<div class="row g-2 my-2">
	{#each buttons as { label, icon, isIconTurned, tooltip, run }}
		<div class="col-{12 / columns}">
			<button
				class="w-100 btn btn-primary d-flex align-items-center justify-content-center gap-1"
				{...tooltipOf(tooltip)}
				onclick={run}>
				{#if icon}<span class={["material-symbols-outlined", isIconTurned && "rotateText"]}>{icon}</span>{/if}
				{#if label}<span>{label}</span>{/if}
			</button>
		</div>
	{/each}
</div>
