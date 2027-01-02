<script lang="ts">
	import { BitsConfig, Tooltip } from "bits-ui"
	import { SvelteSet } from "svelte/reactivity"
	import { type LibraryEntry, libraryEntries } from "../../commands/libraryEntries"
	import { type Hit, searchLibrary } from "../../commands/librarySearch"
	import Icon from "../components/Icon.svelte"
	import IconButton from "../components/IconButton.svelte"
	import Thumbnail from "../components/Thumbnail.svelte"
	import type { LibraryState } from "./libraryState.svelte"

	/** All components to choose from. A click places one. */
	let { library }: { library: LibraryState } = $props()

	$effect.pre(() => {
		// its place in the page is the one of the element around it
		document.getElementById("library").classList.toggle("closed", !library.isOpen)
	})

	/** More would only be slow to draw, and nobody reads them */
	const MAX_HITS = 80
	const [[shapesName, shapes], ...groups] = Map.groupBy(libraryEntries, ({ group }) => group)
	const openGroups = new SvelteSet<string>(["Resistive bipoles"])

	const isSearching = $derived(library.query.trim() !== "")
	const hits = $derived(searchLibrary(library.query).slice(0, MAX_HITS))
	/** The index of the hit that Enter places, the first one of a new search */
	let active = $derived.by(() => {
		void library.query
		return 0
	})
	let list = $state<HTMLElement | null>(null)
	$effect(() => list?.children[active]?.scrollIntoView({ block: "nearest" }))

	/** Around a section */
	const box = "mb-2 overflow-hidden rounded-lg border"

	const place = ({ entry, option }: Hit) => library.place(entry, option?.name)

	function onkeydown(event: KeyboardEvent) {
		if (event.key === "ArrowDown") active = Math.min(active + 1, hits.length - 1)
		else if (event.key === "ArrowUp") active = Math.max(active - 1, 0)
		else if (event.key === "Enter" && hits[active]) place(hits[active])
		else if (event.key === "Escape" && library.query) library.query = ""
		else if (event.key === "Escape") {
			library.input?.blur()
			library.closeIfNarrow()
		} else return
		event.preventDefault()
	}
</script>

{#snippet tile(entry: LibraryEntry)}
	<button
		class="bg-background hover:bg-accent focus-visible:ring-ring flex flex-col items-center gap-1.5 rounded-md border px-0.5 pt-2 pb-1.5 outline-none focus-visible:ring-2"
		title={entry.name}
		data-entry={entry.key}
		onclick={() => library.place(entry)}>
		<span class="flex min-h-11 w-full flex-1 items-center justify-center px-2 [--symbol-height:5.5rem]">
			{#if entry.symbol}
				<Thumbnail symbol={entry.symbol} preset={entry.preset} />
			{:else}
				<Icon name={entry.icon} size={32} />
			{/if}
		</span>
		<span class="text-muted-foreground w-full truncate px-1 text-center text-[10.5px] leading-snug">
			{entry.name}
		</span>
	</button>
{/snippet}

{#snippet tiles(entries: readonly LibraryEntry[])}
	<div class="grid grid-cols-3 gap-1.5 border-t p-1.5">
		{#each entries as entry (entry.key)}{@render tile(entry)}{/each}
	</div>
{/snippet}

{#snippet openSection(name: string, entries: readonly LibraryEntry[])}
	<section class={box} aria-label={name}>
		<h3 class="bg-muted px-2.5 py-1.5 font-medium">{name}</h3>
		{@render tiles(entries)}
	</section>
{/snippet}

<BitsConfig defaultPortalTo="#overlays">
	<Tooltip.Provider delayDuration={600}>
		<div class="bg-panel flex h-full flex-col overflow-hidden rounded-lg border max-[1099px]:shadow-xl">
			<div class="flex shrink-0 items-center gap-1 border-b p-2">
				<div class="relative flex-1">
					<span class="text-muted-foreground pointer-events-none absolute top-1.5 left-2">
						<Icon name="search" size={18} />
					</span>
					<input
						bind:this={library.input}
						bind:value={library.query}
						{onkeydown}
						class="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-8 w-full rounded-md border pr-8 pl-8 outline-none focus-visible:ring-3"
						type="text"
						role="combobox"
						aria-expanded={isSearching}
						aria-controls="libraryHits"
						aria-activedescendant={hits.length > 0 ? `libraryHit${active}` : undefined}
						autocomplete="off"
						spellcheck="false"
						placeholder="Search components"
						aria-label="Search components" />
					{#if library.query}
						<div class="absolute top-0.5 right-0.5">
							<IconButton
								label="Clear the search"
								icon="close"
								size="icon-sm"
								onclick={() => {
									library.query = ""
									library.input?.focus()
								}} />
						</div>
					{/if}
				</div>
				<IconButton label="Close the library" icon="left_panel_close" onclick={() => library.close()} />
			</div>
			<div class="min-h-0 flex-1 overflow-y-auto p-2">
				{#if isSearching}
					<div id="libraryHits" role="listbox" aria-label="Results" bind:this={list}>
						{#each hits as hit, i (hit.entry.key)}
							<button
								id="libraryHit{i}"
								role="option"
								aria-selected={i === active}
								tabindex="-1"
								title={hit.entry.name}
								data-entry={hit.entry.key}
								class={[
									"bg-background mb-1 flex w-full items-center gap-3 rounded-md border px-2 py-1.5 text-left",
									i === active ? "bg-accent" : "hover:bg-accent/60",
								]}
								onclick={() => place(hit)}>
								<span
									class="flex h-9 w-14 shrink-0 items-center justify-center [--symbol-height:2.25rem]">
									{#if hit.entry.symbol}
										<Thumbnail
											symbol={hit.entry.symbol}
											preset={hit.entry.preset}
											option={hit.option?.name} />
									{:else}
										<Icon name={hit.entry.icon} size={24} />
									{/if}
								</span>
								<span class="min-w-0">
									<span class="block leading-snug">{hit.entry.name}</span>
									<span class="text-muted-foreground block truncate text-xs">
										{hit.option ? `with “${hit.option.label}”` : hit.entry.group}
									</span>
								</span>
							</button>
						{/each}
					</div>
					{#if hits.length === 0}
						<p class="text-muted-foreground px-2 py-6 text-center">
							Nothing is called “{library.query.trim()}”. Try a part of its name, such as “res” or “nmos”.
						</p>
					{/if}
				{:else}
					{#if library.recent.length > 0}
						{@render openSection("Recently used", library.recent)}
					{/if}
					{@render openSection(shapesName, shapes)}
					{#each groups as [name, entries] (name)}
						<div class={box}>
							<button
								class="bg-muted hover:bg-accent flex w-full items-center gap-1 px-1.5 py-1.5 text-left font-medium"
								aria-expanded={openGroups.has(name)}
								onclick={() => (openGroups.has(name) ? openGroups.delete(name) : openGroups.add(name))}>
								<Icon name={openGroups.has(name) ? "expand_more" : "chevron_right"} size={18} />
								<span class="flex-1">{name}</span>
								<span class="text-muted-foreground text-xs font-normal">{entries.length}</span>
							</button>
							{#if openGroups.has(name)}{@render tiles(entries)}{/if}
						</div>
					{/each}
				{/if}
			</div>
		</div>
	</Tooltip.Provider>
</BitsConfig>
