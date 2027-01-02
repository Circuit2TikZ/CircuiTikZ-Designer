<script lang="ts">
	import { BitsConfig, Tooltip } from "bits-ui"
	import { SvelteMap } from "svelte/reactivity"
	import type { App } from "../../commands/app"
	import { commands, runCommand } from "../../commands/commands"
	import { titleOf } from "../../model/kinds/components"
	import type { ViewSettings } from "../../state/viewSettings"
	import IconButton from "../components/IconButton.svelte"
	import * as Tabs from "../components/tabs"
	import Annotations, { type Annotation } from "./Annotations.svelte"
	import Document from "./Document.svelte"
	import Layers from "./Layers.svelte"
	import { LayersState } from "./layersState.svelte"
	import Order from "./Order.svelte"
	import Orientation from "./Orientation.svelte"
	import type { PanelState } from "./panelState.svelte"
	import Place from "./Place.svelte"
	import Rows from "./Rows.svelte"
	import Together from "./Together.svelte"
	import { CATEGORIES, type Tab, TABS, type Topic } from "./tabs"

	/** Shows the properties of what is selected, or the settings of the document if nothing is */
	let { app, view, panel }: { app: App; view: ViewSettings; panel: PanelState } = $props()

	const isNothing = $derived(panel.selected.length === 0)
	const rowsOf = (topic: Topic) =>
		CATEGORIES[topic].flatMap((category) => panel.rows.filter((row) => row.category === category))
	const hasContent = (topic: Topic) =>
		CATEGORIES[topic].length === 0 || rowsOf(topic).some(({ type }) => type !== "header")
	const tabs = $derived<readonly Tab[]>(
		isNothing ?
			[
				{ id: "document", name: "Document", topics: [] },
				// the same as with a selection: the list stays open
				{ id: "arrange", name: "Layers", topics: ["layers"] },
			]
		:	TABS.map((tab) => ({ ...tab, topics: tab.topics.filter(hasContent) })).filter(
				({ topics }) => topics.length > 0
			)
	)
	/** The last one that was clicked. It comes back if the next selection has it again. */
	let wanted = $state("")
	const active = $derived(tabs.find(({ id }) => id === wanted) ?? tabs[0])

	// not of the list itself: the groups stay open while another tab is shown
	const layers = $derived(new LayersState(app, () => (wanted = "arrange")))

	/** The texts of the annotations that were switched off, until something else is selected */
	const hidden = $derived.by(() => {
		void panel.selected
		return new SvelteMap<Annotation, string[]>()
	})
	const title = $derived(
		isNothing ? "Nothing selected"
		: panel.selected.length === 1 ? titleOf(panel.selected[0])
		: `${panel.selected.length} components`
	)
	const { rotateLeft, rotateRight, flipHorizontally, flipVertically } = commands
	$effect(() => {
		document.title = ($view.designName ? `${$view.designName} - ` : "") + "CircuiTikZ Designer"
	})
</script>

{#snippet content(topic: Topic)}
	{#if topic === "annotations"}
		<Annotations {panel} {hidden} />
	{:else if topic === "place"}
		<Place {app} {panel} />
		<Together {app} {panel} />
	{:else if topic === "orientation"}
		<Orientation {panel} />
	{:else}
		<Rows {panel} rows={rowsOf(topic)} />
	{/if}
{/snippet}

<!-- the popups aren't inside of the panel, which would cut them off -->
<BitsConfig defaultPortalTo="#overlays">
	<Tooltip.Provider delayDuration={600}>
		<div class="bg-panel flex h-full flex-col overflow-hidden rounded-lg border">
			<div class="flex h-11 shrink-0 items-center gap-0.5 pr-2 pl-3">
				<h2
					class="line-clamp-2 min-w-0 flex-1 text-sm leading-tight font-semibold"
					id="propertiesTitle"
					{title}>
					{title}
				</h2>
				{#if !isNothing}
					{#each [rotateLeft, rotateRight, flipHorizontally, flipVertically, commands.delete] as command (command.name)}
						<IconButton
							label={command.name}
							icon={command.icon}
							shortcut={command.shortcuts?.[0]}
							isTurned={command === flipVertically}
							size="icon-sm"
							onclick={() => runCommand(app, command)} />
					{/each}
				{/if}
			</div>
			<Tabs.Root
				value={active.id}
				onValueChange={(id) => (wanted = id)}
				class="flex min-h-0 flex-1 flex-col gap-0">
				<Tabs.List variant="line" class="h-9! w-full shrink-0 justify-start gap-0 border-b px-2 py-0">
					{#each tabs as { id, name } (id)}
						<Tabs.Trigger
							value={id}
							class="hover:bg-accent data-active:text-primary after:bg-primary! h-full rounded-b-none px-2 text-[13px] after:bottom-[-1px]!">
							{name}
						</Tabs.Trigger>
					{/each}
				</Tabs.List>
				<Tabs.Content value={active.id} class="min-h-0 flex-1 overflow-y-auto p-3 text-[13px]">
					<!--
						New elements for each selection: nothing that was typed, or a problem with it, is left from the last
						one
					-->
					{#key panel.selected}
						{#if active.id === "document"}
							<Document {app} {view} />
						{/if}
						{#each active.topics.filter((topic) => topic !== "layers") as topic (topic)}
							<div class="border-b py-3 first:pt-0 last:border-0 last:pb-0">{@render content(topic)}</div>
						{/each}
					{/key}
					<!-- not new for each selection, which is often made here -->
					{#if active.topics.includes("layers")}
						<section aria-label="Layers">
							{#if !isNothing}
								<h3 class="pt-3 pb-1 font-semibold">Layers</h3>
								<div class="pb-2"><Order {app} {panel} /></div>
							{/if}
							<Layers {app} {layers} />
						</section>
					{/if}
				</Tabs.Content>
			</Tabs.Root>
		</div>
	</Tooltip.Provider>
</BitsConfig>
