<script lang="ts">
	import { type Command, commands, placing } from "../../commands/commands"
	import Dialog from "../components/dialog/Dialog.svelte"
	import { shortcutText } from "../components/shortcutText"
	import * as Tabs from "../components/tabs"

	let isOpen = $state(false)
	export const open = () => void (isOpen = true)

	/** An empty text if there is no way to do it */
	type Action = { what: string; mouse: string; touch: string }
	const ACTIONS: [title: string, actions: Action[]][] = [
		[
			"Canvas",
			[
				{
					what: "Move",
					mouse: "Drag with the right button, or arrow keys if nothing is selected",
					touch: "Drag with two fingers",
				},
				{ what: "Zoom", mouse: "Mouse wheel", touch: "Spread two fingers" },
			],
		],
		[
			"Select",
			[
				{ what: "One component", mouse: "Click it", touch: "Tap it" },
				{ what: "Several", mouse: "Drag a box around them", touch: "Drag a box around them" },
				{ what: "Add to the selection", mouse: "Shift + click or box", touch: "" },
				{ what: "Remove from the selection", mouse: "Ctrl/⌘ + click or box", touch: "" },
				{
					what: "Choose what others are aligned to",
					mouse: "Click one of several selected components",
					touch: "Tap one of several selected components",
				},
			],
		],
		[
			"Change",
			[
				{ what: "Move", mouse: "Drag, or arrow keys for small steps", touch: "Drag" },
				{ what: "Turn or change the shape", mouse: "Drag the blue handles", touch: "Drag the blue handles" },
				{
					what: "Move a label, voltage or current",
					mouse: "Drag it while the tab “Annotations” is open",
					touch: "Drag it while the tab “Annotations” is open",
				},
				{ what: "Without snapping", mouse: "Hold Shift", touch: "" },
			],
		],
		[
			"Draw",
			[
				{
					what: "Place a component",
					mouse: "Choose it in the library, then click. Esc ends it.",
					touch: "Choose it in the library, then tap",
				},
				{ what: "Wire, polygon", mouse: "Click each corner", touch: "Tap each corner" },
				{
					what: "Finish a wire or polygon",
					mouse: "Click the last point again, or Enter",
					touch: "Tap the last point again",
				},
				{ what: "Cancel", mouse: "Esc", touch: "Tap “Select”" },
				{ what: "Straight wire, diagonal edge of a polygon", mouse: "Hold Ctrl", touch: "" },
				{ what: "Square, circle", mouse: "Hold Ctrl", touch: "" },
			],
		],
	]

	const SHORTCUTS: [title: string, list: readonly Command[]][] = [
		["Tools", [commands.openLibrary, commands.select, commands.placeWire, commands.erase, commands.finish]],
		["Files", [commands.open, commands.importCode, commands.save, commands.exportTikz, commands.exportSvg]],
		[
			"Edit",
			[
				commands.undo,
				commands.redo,
				commands.cut,
				commands.copy,
				commands.paste,
				commands.delete,
				commands.selectAll,
				commands.rotateRight,
				commands.rotateLeft,
				commands.flipHorizontally,
				commands.flipVertically,
			],
		],
		["Place a component", placing],
	]
</script>

<Dialog id="helpModal" title="Help" bind:isOpen class="h-full max-w-6xl">
	<Tabs.Root class="min-h-0 flex-1 gap-3" value="start">
		<Tabs.List class="w-full shrink-0">
			<Tabs.Trigger value="start">Mouse and touch</Tabs.Trigger>
			<Tabs.Trigger value="shortcuts">Keyboard shortcuts</Tabs.Trigger>
			<Tabs.Trigger value="files">Saving</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content value="start" class="min-h-0 overflow-y-auto pr-1">
			<table class="w-full">
				<thead>
					<tr class="bg-popover sticky top-0 text-left *:py-1.5 *:pr-3 *:font-semibold">
						<th class="w-1/4"></th>
						<th>Mouse and keyboard</th>
						<th class="w-1/3">Touch</th>
					</tr>
				</thead>
				{#each ACTIONS as [title, actions] (title)}
					<tbody>
						<tr><th class="pt-4 pb-1 text-left font-semibold" colspan="3">{title}</th></tr>
						{#each actions as { what, mouse, touch } (what)}
							<tr class="border-t align-top *:py-1.5 *:pr-3">
								<td class="text-muted-foreground">{what}</td>
								<td>{mouse}</td>
								<td>{touch || "–"}</td>
							</tr>
						{/each}
					</tbody>
				{/each}
			</table>
		</Tabs.Content>
		<Tabs.Content value="shortcuts" class="min-h-0 overflow-y-auto pr-1">
			<div class="gap-8 md:columns-2">
				{#each SHORTCUTS as [title, list] (title)}
					<section class="break-inside-avoid pb-5" aria-label={title}>
						<h3 class="pb-1 font-semibold">{title}</h3>
						<dl class="divide-y border-y">
							{#each list as { name, shortcuts } (name)}
								<div class="flex items-center justify-between gap-3 py-1.5">
									<dt>{name}</dt>
									<dd class="flex shrink-0 gap-1">
										{#each shortcuts as shortcut (shortcut)}
											<kbd class="bg-muted rounded border px-1.5 font-mono text-xs">
												{shortcutText(shortcut)}
											</kbd>
										{/each}
									</dd>
								</div>
							{/each}
						</dl>
					</section>
				{/each}
			</div>
		</Tabs.Content>
		<Tabs.Content value="files" class="min-h-0 overflow-y-auto pr-1">
			<ul class="max-w-3xl list-disc space-y-2 pl-5">
				<li>
					Save your circuit in a file from time to time. The app is still in an early state, and the browser
					can lose what it keeps, e.g. if you clear its data.
				</li>
				<li>
					Each browser tab has its own circuit. It is still there after you reload or close the tab. “Browser
					tabs” in the header lists all of them.
				</li>
				<li>Reloading forgets the steps for undo and redo. If something seems stuck, it can help.</li>
				<li>
					“Open” also reads CircuiTi<i class="font-serif">k</i>Z code. Its own help shows what it understands.
				</li>
			</ul>
		</Tabs.Content>
	</Tabs.Root>
</Dialog>
