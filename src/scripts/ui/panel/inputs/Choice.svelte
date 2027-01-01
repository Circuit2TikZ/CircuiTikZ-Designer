<script lang="ts">
	import * as Select from "../../components/select"
	import { type InputProps, shared } from "./input"
	import Row from "./Row.svelte"
	import Segments from "./Segments.svelte"

	let { rows, change, finish }: InputProps<"choice"> = $props()
	const { label, tooltip, entries } = $derived(rows[0])
	const value = $derived(shared(rows, null))
	/** A few short ones are all visible */
	const areVisible = $derived(entries.length <= 3 && entries.map(({ name }) => name).join("").length <= 18)

	function choose(key: string) {
		change((row) => row.set(key))
		finish()
	}
</script>

<Row {label} {tooltip}>
	{#if areVisible}
		<Segments {label} {value} {entries} {choose} />
	{:else}
		<Select.Root type="single" value={value ?? undefined} onValueChange={choose}>
			<Select.Trigger size="sm" class="bg-background w-full rounded-md text-[13px]" aria-label={label}>
				<span class="truncate">
					{value === null ? "mixed" : entries.find(({ key }) => key === value)?.name}
				</span>
			</Select.Trigger>
			<Select.Content>
				{#each entries as { key, name } (key)}<Select.Item
						class="text-[13px]"
						value={key}
						label={name} />{/each}
			</Select.Content>
		</Select.Root>
	{/if}
</Row>
