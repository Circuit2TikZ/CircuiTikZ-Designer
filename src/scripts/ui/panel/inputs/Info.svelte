<script lang="ts">
	import type { InputProps } from "./input"
	let { rows }: InputProps<"info"> = $props()
</script>

<div class="bg-muted my-1 flex justify-between gap-3 rounded-md px-2 py-1.5" title={rows[0].tooltip}>
	<span class="text-muted-foreground">{rows[0].label}</span><span class="text-right">{rows[0].value}</span>
</div>
