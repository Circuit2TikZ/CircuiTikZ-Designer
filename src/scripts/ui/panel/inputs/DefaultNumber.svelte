<script lang="ts">
	import { effective, type InputProps, type RowOf } from "./input"
	import NumberField from "./NumberField.svelte"
	import Row from "./Row.svelte"
	import Slide from "./Slide.svelte"

	let { rows, change, finish }: InputProps<"defaultNumber"> = $props()
	const { label, slider, tooltip } = $derived(rows[0])
	const value = $derived(rows.every((row) => effective(row) === effective(rows[0])) ? effective(rows[0]) : null)
	const isSet = $derived(rows.some((row) => row.value !== null))

	/** The components can have different limits, e.g. a gate that has at most 16 inputs */
	function limit(value: number, { slider: { step }, typed: { min, max, steps } }: RowOf<"defaultNumber">) {
		const limited = Math.min(Math.max(value, min), max)
		return steps ? min + Math.round((limited - min) / step) * step : limited
	}
	const setTo = (value: number) => change((row) => row.set(limit(value, row)))
</script>

<Row
	{label}
	{tooltip}
	{isSet}
	reset={() => {
		change((row) => row.set(null))
		finish()
	}}>
	<Slide {label} {value} {slider} change={setTo} {finish} />
	<NumberField
		{label}
		{value}
		min={Math.min(...rows.map(({ typed }) => typed.min))}
		max={Math.max(...rows.map(({ typed }) => typed.max))}
		step={slider.step}
		isDefault={!isSet}
		change={setTo}
		{finish} />
</Row>
