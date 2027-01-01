<script lang="ts">
	import Field from "./Field.svelte"
	import { effective, type InputProps, type RowOf, showUnlessTyping } from "./input"
	import ResetButton from "./ResetButton.svelte"

	// The slider and the field show the value that is drawn. It is grey while it follows the default.
	let { rows, change, finish }: InputProps<"defaultNumber"> = $props()
	const { label, slider, typed, tooltip } = $derived(rows[0])
	const isSame = $derived(rows.every((row) => effective(row) === effective(rows[0])))
	const text = $derived(isSame ? String(effective(rows[0])) : "")
	const followsDefault = $derived(rows.every(({ value }) => value === null))

	/** The components can have different limits, e.g. a gate that has at most 16 inputs */
	function limit(value: number, { slider: { step }, typed: { min, max, steps } }: RowOf<"defaultNumber">) {
		const limited = Math.min(Math.max(value, min), max)
		return steps ? min + Math.round((limited - min) / step) * step : limited
	}
</script>

<Field {tooltip} class="flex-nowrap">
	<!-- svelte-ignore a11y_label_has_associated_control -->
	<label class="input-group-text fs-6">{label}</label>
	<input
		class="form-range w-25 flex-grow-1 h-auto px-2 border"
		type="range"
		{...slider}
		{@attach (input) => {
			if (text) input.value = text
		}}
		oninput={({ currentTarget }) => {
			const value = currentTarget.valueAsNumber
			change((row) => row.set(rows.length > 1 ? limit(value, row) : value))
		}}
		onchange={finish} />
	<input
		class={["form-control fs-6", followsDefault && "text-body-tertiary"]}
		style="flex: 0 0 4.5rem"
		type="number"
		title={followsDefault ? "Follows the global default" : ""}
		placeholder={isSame ? "" : "*"}
		min={typed.min}
		max={typed.max}
		step={slider.step}
		{@attach showUnlessTyping(text)}
		oninput={({ currentTarget }) => {
			const value = currentTarget.valueAsNumber
			if (!Number.isNaN(value)) change((row) => row.set(limit(value, row)))
		}}
		onfocusout={({ currentTarget }) => {
			currentTarget.value = text
			finish()
		}} />
	<ResetButton
		disabled={followsDefault}
		reset={() => {
			change((row) => row.set(null))
			finish()
		}} />
</Field>
