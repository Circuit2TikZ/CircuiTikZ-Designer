<script lang="ts">
	import Icon from "../../components/Icon.svelte"

	interface Props {
		label: string
		value: string | null
		entries: readonly { key: string; name: string }[]
		/** Whether the names are the ones of icons */
		areIcons?: boolean
		choose: (key: string) => void
	}
	/** All choices beside each other. Clearly different: normal, hovered, on, and on + hovered */
	let { label, value, entries, areIcons = false, choose }: Props = $props()
</script>

<div class="border-input bg-background flex w-full rounded-md border p-0.5" role="radiogroup" aria-label={label}>
	{#each entries as { key, name } (key)}
		<button
			type="button"
			role="radio"
			aria-checked={value === key}
			aria-label={areIcons ? name.replaceAll("_", " ") : undefined}
			class={[
				"focus-visible:ring-ring flex h-6 min-w-0 flex-1 items-center justify-center rounded-sm px-1 text-xs outline-none focus-visible:ring-2",
				value === key ? "bg-primary text-primary-foreground hover:bg-primary/85" : "hover:bg-accent",
			]}
			onclick={() => choose(key)}>
			{#if areIcons}<Icon {name} size={22} />{:else}<span class="truncate">{name}</span>{/if}
		</button>
	{/each}
</div>
