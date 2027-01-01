<script lang="ts">
	import { Button } from "../components/button"
	import Dialog from "../components/dialog/Dialog.svelte"
	import Icon from "../components/Icon.svelte"
	import IconButton from "../components/IconButton.svelte"
	import type { TabInfo, Tabs } from "../tabs"

	/** The circuits of all browser tabs */
	let { tabs }: { tabs: Tabs } = $props()

	let isOpen = $state(false)
	let list = $state.raw<TabInfo[]>([])
	const totalSize = $derived(list.reduce((sum, { size }) => sum + size, 0))

	async function update() {
		list = await tabs.list()
	}
	export async function open() {
		tabs.onchange = () => void (isOpen && update())
		// not in each update: saving updates the dialogs in other tabs, which would do the same
		tabs.saveCurrentState(false)
		await update()
		isOpen = true
	}

	function sizeText(bytes: number) {
		const units = ["B", "KB", "MB", "GB"]
		const power = Math.min(Math.floor(Math.log2(Math.max(bytes, 1)) / 10), units.length - 1)
		return `${(bytes / 1024 ** power).toFixed(power === 0 ? 0 : 1)} ${units[power]}`
	}
</script>

<Dialog id="tabManagementModal" title="Browser tabs" bind:isOpen class="max-w-3xl">
	{#snippet description()}
		Each browser tab has its own circuit. It is kept in this browser, also after the tab was closed.
	{/snippet}
	<ul class="divide-y rounded-md border" aria-label="Circuits">
		{#each list as { id, name, state, components, size } (id)}
			<li class={["flex min-h-11 items-center gap-2 py-1.5 pr-2 pl-3", state === "this" && "bg-accent"]}>
				<div class="min-w-0 flex-1">
					<div class="truncate font-medium">{name}</div>
					<div class="text-muted-foreground text-xs">
						{components} component{components === 1 ? "" : "s"}, {sizeText(size)}
					</div>
				</div>
				{#if state === "this"}
					<span class="text-muted-foreground px-2">This tab</span>
				{:else if state === "open"}
					<Button
						variant="outline"
						size="sm"
						onclick={() => tabs.highlight(id)}
						title="Its title and icon blink until you go there">
						Highlight
					</Button>
				{:else}
					<Button variant="outline" size="sm" onclick={() => tabs.openTab(id)}>Open</Button>
					<IconButton
						label="Delete {name}"
						icon="delete"
						size="icon-sm"
						onclick={async () => {
							await tabs.remove(id)
							await update()
						}} />
				{/if}
			</li>
		{/each}
	</ul>
	{#snippet footer()}
		<span class="text-muted-foreground flex-1">{sizeText(totalSize)} in total</span>
		<Button
			variant="outline"
			title="Finds out which tabs are really open, e.g. after a crash, and forgets empty circuits"
			onclick={async () => {
				await tabs.checkOpen()
				await update()
			}}>
			<Icon name="refresh" size={18} />Check
		</Button>
		<Button onclick={() => tabs.openTab()}><Icon name="add" size={18} />New tab</Button>
	{/snippet}
</Dialog>
