<script lang="ts">
	import Field from "./Field.svelte"
	import { type InputProps, shared } from "./input"

	let { rows, change, finish }: InputProps<"switch"> = $props()
	/** Null if the components have different values */
	const value = $derived(shared(rows, null))
</script>

<Field tooltip={rows[0].tooltip}>
	<!-- svelte-ignore a11y_label_has_associated_control -->
	<label class="input-group-text flex-grow-1">{rows[0].label}</label>
	<div class="input-group-text form-switch">
		<input
			class={["form-check-input m-0", rows.length > 1 && value === null && "half-way"]}
			type="checkbox"
			role="switch"
			checked={value === true}
			indeterminate={value === null}
			disabled={rows.every((row) => row.disabled)}
			onchange={({ currentTarget: { checked } }) => {
				change((row) => row.set(checked))
				finish()
			}} />
	</div>
</Field>

<style>
	/* Bootstrap has no switch in the middle */
	.half-way {
		background-image: var(--bs-form-check-bg-image);
		background-position-x: 50%;
	}
</style>
