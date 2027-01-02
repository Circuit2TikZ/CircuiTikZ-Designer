<script lang="ts">
	import { createSubscriber } from "svelte/reactivity"
	import type { App } from "../../commands/app"
	import { commands, runCommand } from "../../commands/commands"
	import IconButton from "../components/IconButton.svelte"

	/**
	 * Turns, flips and deletes what is selected, or what is being placed. Always there, without a selection its buttons are
	 * disabled: if it appeared with the first click on a component below it, the second one of a double click would hit it.
	 */
	let { app, class: classes }: { app: App; class: string } = $props()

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
</script>

<div class={classes} role="toolbar" aria-label="Selection">
	{#each [rotateLeft, rotateRight, flipHorizontally, flipVertically, commands.delete] as command (command.name)}
		<IconButton
			label={command.name}
			icon={command.icon}
			shortcut={command.shortcuts?.[0]}
			isTurned={command === flipVertically}
			disabled={!hasSelection && !(isPlacing && command !== commands.delete)}
			onclick={() => runCommand(app, command)} />
	{/each}
</div>
