<script lang="ts">
	import { createSubscriber } from "svelte/reactivity"
	import type { App } from "../../commands/app"
	import { defaultOf, resetDefaults, setDefault } from "../../commands/settings"
	import { DOCUMENT_FONT_SIZES } from "../../model/fontSizes"
	import { DEFAULT_SETTINGS } from "../../save/writeCircuit"
	import { Button } from "../components/button"
	import Dialog from "../components/dialog/Dialog.svelte"
	import IconButton from "../components/IconButton.svelte"
	import * as Tabs from "../components/tabs"
	import Segments from "../panel/inputs/Segments.svelte"
	import DefaultInput from "./DefaultInput.svelte"
	import Section from "./Section.svelte"
	import {
		type ComponentClass,
		componentClasses,
		type DefaultField,
		DOCUMENT_GROUPS,
		type FieldGroup,
		optionGroups,
	} from "./globalDefaults"

	/**
	 * The global defaults: of the whole document, of CircuiTikZ's classes (e.g. all resistors) and of the options of the
	 * library components. Every change is drawn at once and is one undo step.
	 */
	let { app }: { app: App } = $props()
	const { document, history } = $derived(app.editor)

	let isOpen = $state(false)
	let isAsking = $state(false)
	let tab = $state("document")
	let classes = $state.raw<ComponentClass[]>([])
	let options = $state.raw<FieldGroup[]>([])

	export function open() {
		// as for every change of a property: a component that is being placed isn't part of the circuit yet
		app.toolbox.switchTo(app.selectTool)
		// takes a moment, so not when the app starts
		if (classes.length === 0) {
			classes = componentClasses()
			options = optionGroups()
		}
		isOpen = true
	}

	// also e.g. after an undo while it is open
	const subscribe = createSubscriber((update) => app.editor.document.subscribe(update))
	function valueOf(key: string) {
		subscribe()
		return defaultOf(document, key)
	}
	const baseFontSize = $derived.by(() => {
		subscribe()
		return document.settings.baseFontSize
	})
	const finish = () => history.commit()
</script>

{#snippet input(field: DefaultField)}
	<DefaultInput
		editor={app.editor}
		{field}
		value={valueOf(field.key)}
		set={(value) => setDefault(document, field.key, value)}
		{finish} />
	<span class="size-6 shrink-0">
		{#if valueOf(field.key) !== undefined}
			<IconButton
				label="{field.label}: use CircuiTikZ's value"
				icon="restart_alt"
				size="icon-xs"
				side="left"
				onclick={() => {
					setDefault(document, field.key, undefined)
					finish()
				}} />
		{/if}
	</span>
{/snippet}

{#snippet group({ title, note, fields }: FieldGroup)}
	<Section {title}>
		{#if note}<p class="text-muted-foreground border-b px-3 py-1.5 text-xs">{note}</p>{/if}
		{#each fields as field (field.key)}
			<div
				class="hover:bg-accent/40 flex min-h-9 items-center gap-2 border-b pr-1.5 pl-3 last:border-0"
				title={field.hint}>
				<div class="min-w-0 flex-1 leading-tight">
					{field.label}
					<code class="text-muted-foreground ml-1 font-mono text-[0.875rem] break-all max-sm:hidden">
						{field.key}
					</code>
				</div>
				{@render input(field)}
			</div>
		{/each}
	</Section>
{/snippet}

<Dialog id="globalDefaultsModal" title="Global defaults" bind:isOpen class="h-full max-w-6xl">
	{#snippet description()}
		They apply to every component that doesn't set its own value, and are exported as one <code>\ctikzset</code> at the
		start of the picture.
	{/snippet}
	<Tabs.Root class="min-h-0 flex-1 gap-3" bind:value={tab}>
		<Tabs.List class="w-full shrink-0">
			<Tabs.Trigger value="document">Document</Tabs.Trigger>
			<Tabs.Trigger value="classes">Classes</Tabs.Trigger>
			<Tabs.Trigger value="options">Options</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content value="document" class="min-h-0 overflow-y-auto pr-1">
			{#if tab === "document"}
				<Section title="Document font size">
					<div class="flex items-center gap-2 py-1.5 pr-1.5 pl-3 max-sm:flex-col max-sm:items-start">
						<p class="text-muted-foreground min-w-0 flex-1 text-xs">
							The font size of the LaTeX document that will contain the circuit, so that texts have the
							right size here. It isn't exported.
						</p>
						<div class="w-40">
							<Segments
								label="Document font size"
								value={String(baseFontSize)}
								entries={DOCUMENT_FONT_SIZES.map((size) => ({ key: String(size), name: `${size}pt` }))}
								choose={(key) => {
									document.updateSettings({
										baseFontSize: DOCUMENT_FONT_SIZES.find((size) => String(size) === key),
									})
									finish()
								}} />
						</div>
						<span class="size-6 shrink-0">
							{#if baseFontSize !== DEFAULT_SETTINGS.baseFontSize}
								<IconButton
									label="Document font size: use the default"
									icon="restart_alt"
									size="icon-xs"
									side="left"
									onclick={() => {
										document.updateSettings({ baseFontSize: DEFAULT_SETTINGS.baseFontSize })
										finish()
									}} />
							{/if}
						</span>
					</div>
				</Section>
				{#each DOCUMENT_GROUPS as each (each.title)}{@render group(each)}{/each}
			{/if}
		</Tabs.Content>
		<Tabs.Content value="classes" class="min-h-0 overflow-auto pr-1">
			{#if tab === "classes"}
				<p class="text-muted-foreground pb-2">
					CircuiTikZ sorts the components into classes. Scale and thickness are relative: 1 is the size of
					CircuiTikZ. Without a thickness, a class has the one of the bipoles, tripoles, … in the tab
					“Document”.
				</p>
				<table class="w-full">
					<thead>
						<tr class="bg-dialog sticky top-0 z-10 text-left *:py-1.5 *:pr-3 *:font-semibold">
							<th>Class</th>
							<th>Scale</th>
							<th>Thickness</th>
							<th>Fill</th>
						</tr>
					</thead>
					<tbody class="divide-y">
						{#each classes as { name, examples, components, fields } (name)}
							<tr>
								<td class="min-w-40 py-1.5 pr-3" title={components}>
									<code class="font-mono text-xs">{name}</code>{#if name === "default"}
										(all others){/if}
									<div class="text-muted-foreground text-xs">{examples}</div>
								</td>
								{#each [fields.scale, fields.thickness, fields.fill] as field}
									<td class="pr-3" title={field?.hint}>
										{#if field}<div class="flex items-center gap-1">
												{@render input(field)}
											</div>{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</Tabs.Content>
		<Tabs.Content value="options" class="min-h-0 overflow-y-auto pr-1">
			{#if tab === "options"}
				<p class="text-muted-foreground pb-3">
					Styles, and options that CircuiTikZ can switch off again, for every component that has them. Point
					at a row to see which ones these are.
				</p>
				{#each options as each (each.title)}{@render group(each)}{/each}
			{/if}
		</Tabs.Content>
	</Tabs.Root>
	{#snippet footer()}
		<Button id="globalDefaultsReset" variant="destructive" onclick={() => (isAsking = true)}>Reset all</Button>
		<div class="flex-1"></div>
		<Button onclick={() => (isOpen = false)}>Done</Button>
	{/snippet}
	<Dialog id="globalDefaultsConfirmReset" title="Reset all global defaults?" bind:isOpen={isAsking} class="max-w-md">
		<p>
			All values under Document, Classes and Options go back to CircuiTikZ's, and the document font size to 10pt.
			Values that components set themselves stay.
		</p>
		{#snippet footer()}
			<div class="flex-1"></div>
			<Button variant="outline" onclick={() => (isAsking = false)}>Cancel</Button>
			<Button
				variant="destructive"
				onclick={() => {
					resetDefaults(document)
					finish()
					isAsking = false
				}}>
				Reset all
			</Button>
		{/snippet}
	</Dialog>
</Dialog>
