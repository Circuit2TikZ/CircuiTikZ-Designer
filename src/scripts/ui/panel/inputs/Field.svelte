<script lang="ts">
	import type { Snippet } from "svelte"
	import { tooltipOf } from "./input"

	/** The frame that most inputs have: one line with the label at its start */
	let { tooltip, class: classes = "", children }: { tooltip?: string; class?: string; children: Snippet } = $props()
</script>

<div class="row g-2 my-2" {...tooltipOf(tooltip)}>
	<div class="col-12 input-group my-0 {classes}">{@render children()}</div>
</div>
