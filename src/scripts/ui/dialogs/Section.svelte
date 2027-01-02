<script lang="ts">
	import type { Snippet } from "svelte"

	/** A part of a long dialog, in a box with a heading */
	let { title, children }: { title: string; children: Snippet } = $props()
</script>

<section class="mb-4 break-inside-avoid overflow-hidden rounded-lg border last:mb-0" aria-label={title}>
	<h3 class="bg-muted border-b px-3 py-1.5 font-semibold">{title}</h3>
	{@render children()}
</section>
