<script lang="ts">
	import ChoicePreview from "../../components/ChoicePreview.svelte"
	import * as Select from "../../components/select"
	import { type InputProps, resetOf, shared } from "./input"
	import Row from "./Row.svelte"
	import Segments from "./Segments.svelte"

	let { rows, change, finish, preview, sizeOf }: InputProps<"choice"> = $props()
	const reset = $derived(resetOf({ rows, change, finish }))
	const { label, tooltip, entries } = $derived(rows[0])
	const value = $derived(shared(rows, null))
	/** A few short ones are all visible */
	const areVisible = $derived(entries.length <= 3 && entries.map(({ name }) => name).join("").length <= 18)

	function choose(key: string) {
		change((row) => row.set(key))
		finish()
	}
</script>

<Row {label} {tooltip} {...reset}>
	{#if areVisible}
		<Segments {label} {value} {entries} {choose} />
	{:else}
		<Select.Root type="single" value={value ?? undefined} onValueChange={choose}>
			<Select.Trigger size="sm" class="bg-background w-full rounded-md text-[13px]" aria-label={label}>
				{#if preview && value !== null}<ChoicePreview {preview} key={value} isSmall />{/if}
				<span class="flex-1 truncate text-left">
					{value === null ? "mixed" : entries.find(({ key }) => key === value)?.name}
				</span>
			</Select.Trigger>
			<Select.Content>
				{#each entries as { key, name } (key)}<Select.Item class="text-[13px]" value={key} label={name}>
						{#if preview}<ChoicePreview {preview} {key} />{/if}<span
							class={[sizeOf && "leading-tight"]}
							style:font-size={sizeOf ? `${sizeOf(key)}px` : undefined}>
							{name}
						</span>
					</Select.Item>{/each}
			</Select.Content>
		</Select.Root>
	{/if}
</Row>
