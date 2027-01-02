<script lang="ts">
	import { type InputProps, shared, showUnlessTyping } from "./input"

	let { rows, change, finish }: InputProps<"textArea"> = $props()
	const text = $derived(shared(rows, null))
</script>

<textarea
	class="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 my-1 min-h-16 w-full rounded-md border px-2 py-1 outline-none focus-visible:ring-3"
	aria-label={rows[0].label}
	placeholder={text === null ? "mixed" : "Text"}
	{@attach showUnlessTyping(text ?? "")}
	oninput={({ currentTarget: { value } }) => change((row) => row.set(value))}
	onfocusout={finish}></textarea>
