<script lang="ts">
	import Field from "./Field.svelte"
	import { type InputProps, shared, showUnlessTyping } from "./input"

	let { rows, change, finish }: InputProps<"name"> = $props()
	const text = $derived(shared(rows, "*") ?? "")
	let problem = $state("")

	/** Two components can't have the same one, so for several it can only be removed */
	function problemOf(text: string): string {
		if (rows.length === 1) return rows[0].problem(text)
		return text === "" ? "" : `Several components can't have the same ${rows[0].label.toLowerCase()}!`
	}
</script>

<Field tooltip={rows[0].tooltip} class="has-validation">
	<span class="input-group-text">{rows[0].label}</span>
	<input
		class={["form-control", problem && "is-invalid"]}
		type="text"
		{@attach showUnlessTyping(text)}
		oninput={({ currentTarget: { value } }) => {
			problem = problemOf(value)
			if (!problem) change((row) => row.set(value))
		}}
		onfocusout={({ currentTarget }) => {
			// the last valid one
			currentTarget.value = text
			problem = ""
			finish()
		}} />
	<div class={["col-12 invalid-feedback", !problem && "d-none"]}>{problem && `Invalid! ${problem}`}</div>
</Field>
