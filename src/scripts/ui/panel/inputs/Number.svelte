<script lang="ts">
	import { type InputProps, resetOf, shared } from "./input"
	import NumberField from "./NumberField.svelte"
	import Row from "./Row.svelte"
	import Slide from "./Slide.svelte"

	let { rows, change, finish }: InputProps<"number"> = $props()
	const reset = $derived(resetOf({ rows, change, finish }))
	const { label, slider, typed, unit, tooltip } = $derived(rows[0])
	const value = $derived(shared(rows, null))
	const setTo = (value: number) => change((row) => row.set(value))
</script>

<Row {label} {tooltip} {...reset}>
	<Slide {label} {value} {slider} change={setTo} {finish} />
	<NumberField {label} {value} {unit} min={typed.min} max={typed.max} step={slider.step} change={setTo} {finish} />
</Row>
