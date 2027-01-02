<script lang="ts">
	import { type Color, hexColor } from "../../../model/color"
	import Field from "./Field.svelte"
	import type { InputProps } from "./input"

	let { rows, change, finish }: InputProps<"color"> = $props()
	const hexOf = (color: Color) => color && hexColor(color)
	/** Null for the default color, or if the components have different ones */
	const color = $derived(
		rows.every(({ value }) => hexOf(value) === hexOf(rows[0].value)) ? hexOf(rows[0].value) : null
	)
	let input: HTMLInputElement

	/** A color that is the same already stays as it was saved */
	const setTo = (color: Color) => change((row) => (hexOf(row.value) === color ? {} : row.set(color)))
</script>

<Field tooltip={rows[0].tooltip}>
	<!-- svelte-ignore a11y_label_has_associated_control -->
	<label class="input-group-text">{rows[0].label || "Choose color"}</label>
	<div class="input-group-text">
		<input
			class="form-check-input mt-0"
			type="checkbox"
			checked={color !== null}
			onchange={({ currentTarget: { checked } }) => {
				setTo(checked ? input.value : null)
				finish()
			}} />
	</div>
	<input
		bind:this={input}
		class="form-control form-control-color"
		type="color"
		{@attach (input) => {
			// without one, it keeps the last color for when the checkbox is checked again
			if (color) input.value = color
		}}
		oninput={() => {
			if (color !== null) setTo(input.value)
		}}
		onchange={finish} />
</Field>
