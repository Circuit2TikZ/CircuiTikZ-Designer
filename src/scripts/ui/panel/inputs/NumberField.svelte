<script lang="ts">
	import { fieldClass, showUnlessTyping } from "./input"

	interface Props {
		label: string
		/** Null if the components have different values */
		value: number | null
		unit?: string
		min: number
		max: number
		step: number
		isDefault?: boolean
		/** Instead of a value that is null */
		placeholder?: string
		/** Takes the room that there is, instead of the width of the column */
		grows?: boolean
		change: (value: number) => void
		finish: () => void
	}
	let {
		label,
		value,
		unit,
		min,
		max,
		step,
		isDefault = false,
		placeholder = "mixed",
		grows = false,
		change,
		finish,
	}: Props = $props()
	const text = $derived(value === null ? "" : String(Number(value.toFixed(4))))
</script>

<span class={["relative flex", grows ? "min-w-0 flex-1" : "w-[5.75rem] shrink-0"]}>
	<input
		class={[
			fieldClass,
			"[appearance:textfield] [&::-webkit-inner-spin-button]:hidden",
			unit && "pr-7",
			isDefault && "text-muted-foreground",
		]}
		type="number"
		aria-label={label}
		placeholder={value === null ? placeholder : ""}
		{min}
		{max}
		{step}
		{@attach showUnlessTyping(text)}
		oninput={({ currentTarget: { valueAsNumber } }) => {
			if (!Number.isNaN(valueAsNumber)) change(Math.min(Math.max(valueAsNumber, min), max))
		}}
		onkeydown={(event) => event.key === "Enter" && event.currentTarget.blur()}
		onfocusout={({ currentTarget }) => {
			currentTarget.value = text
			finish()
		}} />
	{#if unit}<span
			class="text-muted-foreground pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs">
			{unit}
		</span>{/if}
</span>
