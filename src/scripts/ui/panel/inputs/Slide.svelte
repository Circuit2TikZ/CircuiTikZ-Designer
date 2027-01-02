<script lang="ts">
	import { onDestroy } from "svelte"
	import { Slider } from "../../components/slider"
	import type { Slider as Range } from "../../../model/rows"

	interface Props {
		label: string
		/** Null if the components have different values: the slider is in the middle then */
		value: number | null
		slider: Range
		change: (value: number) => void
		finish?: () => void
	}
	let { label, value, slider, change, finish }: Props = $props()
	const { min, max, step } = $derived(slider)
	/** Whether something was changed since the last step */
	let isChanging = false
	function commit() {
		isChanging = false
		finish?.()
	}
	// e.g. if something else is selected with the keyboard during the drag
	onDestroy(() => isChanging && commit())
	/** As the slider can show it: a typed value can be beyond it or between its steps */
	const shown = $derived.by(() => {
		const wanted = Math.min(Math.max(value ?? (min + max) / 2, min), max)
		return Number((min + Math.round((wanted - min) / step) * step).toFixed(6))
	})
</script>

<Slider
	type="single"
	aria-label={label}
	class={["min-w-0 flex-1", value === null && "opacity-50"].filter(Boolean).join(" ")}
	value={shown}
	{min}
	{max}
	{step}
	onValueChange={(next: number) => {
		// not if only the slider rounds the value
		if (Math.abs(next - shown) <= 1e-9) return
		isChanging = true
		change(Number(next.toFixed(6)))
	}}
	onValueCommit={commit} />
