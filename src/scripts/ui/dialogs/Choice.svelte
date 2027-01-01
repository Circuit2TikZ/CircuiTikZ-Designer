<script lang="ts">
	import { type InputProps, shared } from "../panel/inputs/input"

	/** @prop code is shown beside the label */
	let { rows, change, finish, code }: InputProps<"choice"> & { code?: string } = $props()
	/** Null if the components have different values */
	const value = $derived(shared(rows, null))
</script>

<div class="row g-2 my-2" title={rows[0].tooltip}>
	<div class="col-12 input-group my-0">
		<!-- svelte-ignore a11y_label_has_associated_control -->
		<label class={["input-group-text", code && "gap-3"]}>
			{rows[0].label}{#if code}<code class="ms-auto small">{code}</code>{/if}
		</label>
		<select
			class="form-select"
			name="anchor"
			value={value ?? ""}
			onchange={({ currentTarget }) => {
				const key = currentTarget.value
				change((row) => row.set(key))
				finish()
			}}>
			{#if value === null}<option value="">choose one</option>{/if}
			{#each rows[0].entries as { key, name } (key)}<option value={key}>{name}</option>{/each}
		</select>
	</div>
</div>
