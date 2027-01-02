<script lang="ts">
	import type { InputProps } from "./input"
	import IconButton from "../../components/IconButton.svelte"

	let { rows, change, finish }: InputProps<"importedOptions"> = $props()
	const options = $derived([...new Map(rows.flatMap((row) => Object.entries(row.value)))])
</script>

{#if options.length > 0}
	<div class="bg-muted my-1 rounded-md p-2" title={rows[0].tooltip}>
		<p class="text-muted-foreground pb-1 text-xs">{rows[0].label}</p>
		{#each options as [key, value] (key)}
			<div class="flex items-center gap-2">
				<code class="flex-1 text-xs break-words">{value === true ? key : `${key}=${value}`}</code>
				<IconButton
					label="Remove this option"
					icon="close"
					size="icon-xs"
					side="left"
					onclick={() => {
						change((row) => {
							const { [key]: _, ...rest } = row.value
							return row.set(rest)
						})
						finish()
					}} />
			</div>
		{/each}
	</div>
{/if}
