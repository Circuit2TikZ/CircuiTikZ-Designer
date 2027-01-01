<script lang="ts">
	import { type InputProps, shared, showUnlessTyping, tooltipOf } from "./input"

	let { rows, change, finish }: InputProps<"textArea"> = $props()
	const text = $derived(shared(rows, "*") ?? "")
</script>

<div class="row g-2 my-2" {...tooltipOf(rows[0].tooltip)}>
	<div class="col-12 mt-0">
		<textarea
			class="form-control"
			placeholder="text component"
			{@attach showUnlessTyping(text)}
			oninput={({ currentTarget: { value } }) => change((row) => row.set(value))}
			onfocusout={finish}></textarea>
	</div>
</div>
