<script lang="ts">
	import type { PinLabel } from "../../../ctikz/pinLabels"
	import Field from "./Field.svelte"
	import { showUnlessTyping } from "./input"

	interface Props {
		label: string
		/** What is drawn at each component */
		labels: readonly PinLabel[]
		problemOf: (text: string) => string
		/** Whether it is the label of a pin, with buttons for the clock wedge and the negation circle */
		isPin?: boolean
		set: <Part extends keyof PinLabel>(part: Part, value: PinLabel[Part]) => void
		finish: () => void
		tooltip?: string
	}
	/** A LaTeX text inside of a symbol */
	let { label, labels, problemOf, isPin = false, set, finish, tooltip }: Props = $props()

	const isSame = $derived(labels.every(({ text }) => text === labels[0].text))
	const shown = $derived(isSame ? labels[0].text : "")
	let problem = $state("")

	const BUTTONS = [
		{ part: "clock", symbol: "▷", name: "Clock input" },
		{ part: "negated", symbol: "○", name: "Negated" },
	] as const
	const isOn = (part: "clock" | "negated") => labels.every((label) => label[part])
</script>

<Field {tooltip} class="has-validation">
	<span class="input-group-text">{label}</span>
	<input
		class={["form-control", problem && "is-invalid"]}
		type="text"
		aria-label={isPin ? `Text of ${label.toLowerCase()}` : label}
		title={"LaTeX text, e.g. $Q_1$ for a formula or \\ctikztextnot{Q} for a line above it"}
		placeholder={isSame ? "" : "different texts"}
		{@attach showUnlessTyping(shown)}
		oninput={({ currentTarget }) => {
			const text = currentTarget.value.trim()
			problem = problemOf(text)
			if (!problem) set("text", text)
		}}
		onfocusout={({ currentTarget }) => {
			// the last valid one
			currentTarget.value = shown
			problem = ""
			finish()
		}} />
	{#if isPin}
		{#each BUTTONS as { part, symbol, name } (part)}
			<button
				type="button"
				class={["btn btn-outline-secondary px-2", isOn(part) && "active"]}
				title={name}
				aria-label="{name}, {label.toLowerCase()}"
				aria-pressed={isOn(part)}
				onclick={() => {
					set(part, !isOn(part))
					finish()
				}}>
				{symbol}
			</button>
		{/each}
	{/if}
	<div class="invalid-feedback">{problem}</div>
</Field>
