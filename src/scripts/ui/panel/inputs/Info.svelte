<script lang="ts">
	import { type InputProps, tooltipOf } from "./input"

	let { rows }: InputProps<"info"> = $props()
</script>

<div
	class="row mx-0 my-2 border border-info-subtle bg-info-subtle text-info-emphasis rounded"
	{...tooltipOf(rows[0].tooltip)}>
	<span class="text-start col-auto me-3">{rows[0].label}</span>
	<span class="text-end col">{rows[0].value}</span>
</div>
