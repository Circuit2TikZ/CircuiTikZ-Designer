<script lang="ts">
	import { toHex, toXcolor } from "../../../ctikz/color"
	import Field from "./Field.svelte"
	import { effective, type InputProps } from "./input"
	import ResetButton from "./ResetButton.svelte"

	// The value is an xcolor expression, so that an imported one like `red!50` is exported as it was
	let { rows, change, finish }: InputProps<"defaultColor"> = $props()
	const isSet = $derived(rows.some(({ value }) => value !== null))
</script>

<Field tooltip={rows[0].tooltip} class="flex-nowrap">
	<!-- svelte-ignore a11y_label_has_associated_control -->
	<label class="input-group-text fs-6">{rows[0].label}</label>
	<input
		class="form-control form-control-color flex-grow-1"
		type="color"
		title={isSet ? "" : "Follows the global default"}
		value={toHex(effective(rows[0])) ?? "#000000"}
		oninput={({ currentTarget }) => {
			const color = toXcolor(currentTarget.value)
			change((row) => row.set(color))
		}}
		onchange={finish} />
	<ResetButton
		disabled={!isSet}
		reset={() => {
			change((row) => row.set(null))
			finish()
		}} />
</Field>
