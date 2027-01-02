<script lang="ts">
	import { createSubscriber } from "svelte/reactivity"
	import type { App } from "../../commands/app"
	import { type Command, commands, runCommand } from "../../commands/commands"
	import IconButton from "../components/IconButton.svelte"
	import type { SystemClipboard } from "../systemClipboard"

	/**
	 * Turns, flips, copies and deletes what is selected, and pastes. Some also for what is being placed. Always there, without a selection its buttons are
	 * disabled: if it appeared with the first click on a component below it, the second one of a double click would hit it.
	 */
	let { app, clipboard, class: classes }: { app: App; clipboard: SystemClipboard; class: string } = $props()

	const { rotateLeft, rotateRight, flipHorizontally, flipVertically } = commands
	const subscribe = createSubscriber((update) => {
		const { selection, history } = app.editor
		// undo changes the selection without an event of its own
		const ends = [app.toolbox.subscribe(update), selection.subscribe(update), history.subscribe(update)]
		return () => ends.forEach((end) => end())
	})
	const hasSelection = $derived.by(() => {
		subscribe()
		return app.editor.selection.size > 0
	})
	const isPlacing = $derived.by(() => {
		subscribe()
		return app.toolbox.active === app.placeTool
	})
	const isCarrying = $derived.by(() => {
		subscribe()
		return app.toolbox.active === app.carryTool
	})
</script>

{#snippet button(command: Command, isDisabled: boolean, run = () => void runCommand(app, command))}
	<IconButton
		label={command.name}
		icon={command.icon}
		shortcut={command.shortcuts?.[0]}
		isTurned={command === flipVertically}
		disabled={isDisabled}
		onclick={run} />
{/snippet}

<div class={[classes, "flex-wrap justify-center"]} role="toolbar" aria-label="Selection">
	{#each [rotateLeft, rotateRight, flipHorizontally, flipVertically] as command (command.name)}
		{@render button(command, !hasSelection && !isPlacing)}
	{/each}
	<div class="bg-border mx-1 h-5 w-px"></div>
	{@render button(commands.cut, !hasSelection || isCarrying, clipboard.cut)}
	{@render button(commands.copy, !hasSelection || isCarrying, clipboard.copy)}
	{@render button(commands.paste, false, clipboard.paste)}
	{@render button(commands.delete, !hasSelection)}
</div>
