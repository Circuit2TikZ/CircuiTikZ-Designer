<script lang="ts">
	import { Switch } from "../../components/switch"
	import { type InputProps, resetOf, shared } from "./input"
	import Row from "./Row.svelte"

	let { rows, change, finish }: InputProps<"switch"> = $props()
	const reset = $derived(resetOf({ rows, change, finish }))
	const value = $derived(shared(rows, null))
	const isMixed = $derived(rows.length > 1 && value === null)
</script>

<Row label={rows[0].label} tooltip={rows[0].tooltip} {...reset}>
	<Switch
		aria-label={rows[0].label}
		disabled={rows.every(({ disabled }) => disabled)}
		bind:checked={
			() => value === true,
			(checked) => {
				change((row) => row.set(checked))
				finish()
			}
		} />
	{#if isMixed}<span class="text-muted-foreground text-xs">mixed</span>{/if}
</Row>
