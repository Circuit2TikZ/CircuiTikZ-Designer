<script lang="ts">
	import { type InputProps, resetOf, shared } from "./input"
	import Row from "./Row.svelte"
	import Segments from "./Segments.svelte"

	let { rows, change, finish }: InputProps<"buttons"> = $props()
	const reset = $derived(resetOf({ rows, change, finish }))
	const { label, tooltip, entries } = $derived(rows[0])
</script>

<Row {label} {tooltip} {...reset}>
	<Segments
		{label}
		{entries}
		areIcons
		value={shared(rows, null)}
		choose={(key) => {
			change((row) => row.set(key))
			finish()
		}} />
</Row>
