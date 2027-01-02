<script lang="ts">
	import { BitsConfig, Tooltip } from "bits-ui"
	import { createSubscriber } from "svelte/reactivity"
	import type { App } from "../../commands/app"
	import { type Command, commands, runCommand } from "../../commands/commands"
	import IconButton from "../components/IconButton.svelte"
	import type { LibraryState } from "../library/libraryState.svelte"
	import SelectionToolbar from "./SelectionToolbar.svelte"

	/** The tools and the view, over the canvas */
	let { app, library }: { app: App; library: LibraryState } = $props()

	const subscribe = createSubscriber((update) => app.toolbox.subscribe(update))
	const active = $derived.by(() => {
		subscribe()
		const { toolbox, placeTool } = app
		if (toolbox.active !== placeTool) return toolbox.active.name
		return placeTool.component?.kind === "wire" ? "wire" : "component"
	})
	const bar = "bg-popover pointer-events-auto flex items-center gap-0.5 rounded-lg border p-1 shadow-sm"
</script>

{#snippet button(id: string, command: Command, pressed?: boolean)}
	<IconButton
		{id}
		label={command.name}
		icon={command.icon}
		shortcut={command.shortcuts?.[0]}
		{pressed}
		onclick={() => runCommand(app, command)} />
{/snippet}

<BitsConfig defaultPortalTo="#overlays">
	<Tooltip.Provider delayDuration={600}>
		<!-- the one for the selection is in the middle, or below the others if the canvas is too narrow -->
		<div class="@container">
			<div
				class="grid grid-cols-[auto_auto] items-start gap-2 p-2 @min-[32.5rem]:grid-cols-[1fr_auto_1fr] pointer-coarse:@max-[41rem]:grid-cols-[auto_auto]">
				<div class={[bar, "justify-self-start"]} role="toolbar" aria-label="Tools">
					<IconButton
						id="addComponentButton"
						label={library.isOpen ? "Close the library" : "Open the library"}
						icon="add"
						shortcut="q"
						pressed={library.isOpen}
						onclick={(event) =>
							library.isOpen ?
								library.close()
							:	library.open((event as PointerEvent).pointerType !== "touch")} />
					<div class="bg-border mx-1 h-5 w-px"></div>
					{@render button("modeDragPan", commands.select, active === "select")}
					{@render button("modeDrawLine", commands.placeWire, active === "wire")}
					{@render button("modeEraser", commands.erase, active === "erase")}
				</div>
				<SelectionToolbar
					{app}
					class="{bar} order-last col-span-2 justify-self-center @min-[32.5rem]:order-none @min-[32.5rem]:col-span-1 pointer-coarse:@max-[41rem]:order-last pointer-coarse:@max-[41rem]:col-span-2" />
				<div class={[bar, "justify-self-end"]} role="toolbar" aria-label="Undo and view">
					{@render button("undoButton", commands.undo)}
					{@render button("redoButton", commands.redo)}
					<div class="bg-border mx-1 h-5 w-px"></div>
					{@render button("fitViewButton", commands.fitView)}
					{@render button("resetViewButton", commands.resetView)}
				</div>
			</div>
		</div>
	</Tooltip.Provider>
</BitsConfig>
