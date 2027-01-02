<script lang="ts">
	import { type InputProps, tooltipOf } from "./input"

	let { rows, change, finish }: InputProps<"importedOptions"> = $props()
	const isDrawn = $derived(rows.every(({ drawn }) => drawn))

	/** The options of all components, as they are shown */
	const options = $derived.by(() => {
		const values = new Map<string, Set<string>>()
		for (const [key, value] of rows.flatMap((row) => Object.entries(row.value))) {
			values.set(key, (values.get(key) ?? new Set()).add(String(value)))
		}
		return [...values].map(([key, [first, ...others]]) => ({
			key,
			text:
				others.length > 0 ? `${key} (different values)`
				: first === "true" ? key
				: `${key}=${first}`,
		}))
	})

	function remove(key: string) {
		change((row) => {
			const { [key]: _, ...rest } = row.value
			return row.set(rest)
		})
		finish()
	}
</script>

<div
	class={[
		"mx-0 my-2 p-2 border border-info-subtle bg-info-subtle rounded text-info-emphasis",
		options.length === 0 && "d-none",
	]}
	{...tooltipOf(rows[0].tooltip)}>
	<div>{rows[0].label}</div>
	<div>
		{#each options as { key, text } (key)}
			<div class="d-flex align-items-center mt-1">
				<span class="flex-grow-1 text-break">{text}{isDrawn ? "" : " (not drawn)"}</span>
				<button
					type="button"
					class="btn-close ms-2 flex-shrink-0"
					title="Remove this option"
					aria-label="Remove {text}"
					onclick={() => remove(key)}></button>
			</div>
		{/each}
	</div>
</div>
