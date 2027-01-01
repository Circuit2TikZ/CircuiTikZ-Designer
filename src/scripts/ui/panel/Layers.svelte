<script lang="ts">
	import type { App } from "../../commands/app"
	import type { AnyComponent } from "../../model/kinds/components"
	import Layer from "./Layer.svelte"
	import type { LayersState } from "./layersState.svelte"

	/** All components, the front one at the top */
	let { app, layers }: { app: App; layers: LayersState } = $props()
	$effect(() => layers.follow())
</script>

{#if layers.components.length > 0}
	<ul aria-label="Layers, the front one first" class="list-none space-y-px">
		{#each layers.components.toReversed() as component, i (component.id)}
			<Layer
				{app}
				{layers}
				component={component as AnyComponent}
				isFront={i === 0}
				isBack={i === layers.components.length - 1} />
		{/each}
	</ul>
{:else}
	<p class="text-muted-foreground py-6 text-center">There are no components yet.</p>
{/if}
