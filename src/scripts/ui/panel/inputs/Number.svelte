<script lang="ts">
	import Field from "./Field.svelte"
	import { type InputProps, shared, showUnlessTyping } from "./input"

	let { rows, change, finish }: InputProps<"number"> = $props()
	const { label, slider, typed, unit, tooltip } = $derived(rows[0])
	/** Empty if the components have different values: the slider is in the middle then */
	const text = $derived(String(shared(rows, "")))

	function setTo(value: number) {
		if (!Number.isNaN(value)) change((row) => row.set(value))
	}
</script>

<Field {tooltip}>
	<!-- svelte-ignore a11y_label_has_associated_control -->
	<label class="input-group-text fs-6">{label}</label>
	<input
		class="form-range w-25 flex-grow-1 h-100 px-2 border"
		type="range"
		{...slider}
		{@attach (input) => {
			input.value = text
		}}
		oninput={({ currentTarget }) => setTo(currentTarget.valueAsNumber)}
		onchange={finish} />
	<input
		class="form-control fs-6"
		style="min-width: 4.5rem"
		type="number"
		min={typed.min}
		max={typed.max}
		step={slider.step}
		{@attach showUnlessTyping(text)}
		oninput={({ currentTarget }) => setTo(Math.min(Math.max(currentTarget.valueAsNumber, typed.min), typed.max))}
		onfocusout={({ currentTarget }) => {
			currentTarget.value = text
			finish()
		}} />
	<!-- svelte-ignore a11y_label_has_associated_control -->
	{#if unit}<label class="input-group-text fs-6">{text === "" ? "" : unit}</label>{/if}
</Field>
