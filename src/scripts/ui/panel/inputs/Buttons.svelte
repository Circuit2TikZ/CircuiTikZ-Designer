<script lang="ts">
	import Field from "./Field.svelte"
	import { type InputProps, shared } from "./input"

	let { rows, change, finish }: InputProps<"buttons"> = $props()
	const id = $derived(rows[0].id)
	const value = $derived(shared(rows, null))
</script>

<Field tooltip={rows[0].tooltip}>
	<span class="col-4 input-group-text">{rows[0].label}</span>
	{#each rows[0].entries as { key, name } (key)}
		<input
			class="btn-check"
			type="radio"
			name={id}
			id="{id}-{key}"
			checked={value === key}
			onchange={() => {
				change((row) => row.set(key))
				finish()
			}} />
		<label
			class="btn btn-outline-secondary fs-5 d-flex align-items-center justify-content-center px-1 flex-grow-1 material-symbols-outlined"
			for="{id}-{key}">
			{name}
		</label>
	{/each}
</Field>
