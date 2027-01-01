<script lang="ts">
	import { fieldClass, type InputProps, shared, showUnlessTyping } from "./input"
	import Row from "./Row.svelte"

	let { rows, change, finish }: InputProps<"formula"> = $props()
	/** Null if the components have different texts */
	const text = $derived(shared(rows, null))
	const dollar = "text-muted-foreground pointer-events-none absolute top-1 font-serif"
</script>

<Row label="Text" tooltip={rows[0].tooltip ?? "A LaTeX formula, e.g. R_1"}>
	<div class="relative w-full">
		<span class={[dollar, "left-2"]}>$</span>
		<input
			class={[fieldClass, "px-5 font-mono text-xs"]}
			type="text"
			aria-label={rows[0].label}
			placeholder={text === null ? "mixed" : ""}
			{@attach showUnlessTyping(text ?? "")}
			oninput={({ currentTarget: { value } }) => change((row) => row.set(value))}
			onkeydown={(event) => event.key === "Enter" && event.currentTarget.blur()}
			onfocusout={finish} />
		<span class={[dollar, "right-2"]}>$</span>
	</div>
</Row>
