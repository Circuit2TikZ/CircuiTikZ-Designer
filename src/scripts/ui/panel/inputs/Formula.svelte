<script lang="ts">
	import Field from "./Field.svelte"
	import { type InputProps, shared, showUnlessTyping } from "./input"

	let { rows, change, finish }: InputProps<"formula"> = $props()
	const text = $derived(shared(rows, "*") ?? "")
</script>

<Field tooltip={rows[0].tooltip}>
	<span class="input-group-text">$</span>
	<input
		class="form-control"
		type="text"
		{@attach showUnlessTyping(text)}
		oninput={({ currentTarget: { value } }) => change((row) => row.set(value))}
		onfocusout={finish} />
	<div class="input-group-text">$</div>
</Field>
