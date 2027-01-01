<script lang="ts">
	import { BitsConfig, Tooltip } from "bits-ui"
	import { createSubscriber } from "svelte/reactivity"
	import type { App } from "../../commands/app"
	import { type Command, commands, runCommand } from "../../commands/commands"
	import IconButton from "../components/IconButton.svelte"
	import type { LibraryState } from "../library/libraryState.svelte"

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
		<div class="flex flex-wrap justify-between gap-2 p-2">
			<div class={bar} role="toolbar" aria-label="Tools">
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
			<div class={bar} role="toolbar" aria-label="Undo and view">
				{@render button("undoButton", commands.undo)}
				{@render button("redoButton", commands.redo)}
				<div class="bg-border mx-1 h-5 w-px"></div>
				{@render button("fitViewButton", commands.fitView)}
				{@render button("resetViewButton", commands.resetView)}
			</div>
		</div>
	</Tooltip.Provider>
</BitsConfig>
