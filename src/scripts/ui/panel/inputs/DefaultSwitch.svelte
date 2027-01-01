<script lang="ts">
	import Field from "./Field.svelte"
	import { effective, type InputProps } from "./input"
	import ResetButton from "./ResetButton.svelte"

	// The switch shows what is drawn. It is half-way only if the components are drawn differently.
	let { rows, change, finish }: InputProps<"defaultSwitch"> = $props()
	const isOn = $derived(rows.every(effective))
	const isMixed = $derived(!isOn && rows.some(effective))
</script>

<Field tooltip={rows[0].tooltip}>
	<!-- svelte-ignore a11y_label_has_associated_control -->
	<label class="input-group-text flex-grow-1">
		{rows[0].label}<span class="text-body-secondary ms-1" hidden={rows.some(({ value }) => value !== null)}>
			(default)
		</span>
	</label>
	<div class="input-group-text form-switch">
		<input
			class="form-check-input m-0"
			type="checkbox"
			role="switch"
			checked={isOn}
			indeterminate={isMixed}
			onchange={({ currentTarget: { checked } }) => {
				change((row) => row.set(checked))
				finish()
			}} />
	</div>
	<ResetButton
		disabled={rows.every(({ value }) => value === null)}
		reset={() => {
			change((row) => row.set(null))
			finish()
		}} />
</Field>
