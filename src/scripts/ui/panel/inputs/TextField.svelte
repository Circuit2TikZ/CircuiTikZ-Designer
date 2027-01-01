<script lang="ts">
	import { fieldClass, showUnlessTyping } from "./input"

	interface Props {
		label: string
		/** Null if the components have different texts */
		text: string | null
		problemOf: (text: string) => string
		/** Whether spaces around the text don't count */
		trims?: boolean
		change: (text: string) => void
		finish: () => void
	}
	/** A text that is only saved if nothing is wrong with it */
	let { label, text, problemOf, trims = false, change, finish }: Props = $props()
	let problem = $state("")
</script>

<div class="w-full min-w-0">
	<input
		class={fieldClass}
		type="text"
		aria-label={label}
		aria-invalid={problem !== "" || undefined}
		placeholder={text === null ? "mixed" : ""}
		{@attach showUnlessTyping(text ?? "")}
		oninput={({ currentTarget }) => {
			const typed = trims ? currentTarget.value.trim() : currentTarget.value
			problem = problemOf(typed)
			if (!problem) change(typed)
		}}
		onkeydown={(event) => event.key === "Enter" && event.currentTarget.blur()}
		onfocusout={({ currentTarget }) => {
			// the last valid one
			currentTarget.value = text ?? ""
			problem = ""
			finish()
		}} />
	{#if problem}<p class="text-destructive py-1 text-xs">{problem}</p>{/if}
</div>
