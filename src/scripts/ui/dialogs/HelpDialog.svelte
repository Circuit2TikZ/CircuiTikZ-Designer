<script lang="ts">
	import { type Command, commands, placing } from "../../commands/commands"
	import Dialog from "../components/dialog/Dialog.svelte"
	import { shortcutText } from "../components/shortcutText"
	import * as Tabs from "../components/tabs"
	import Section from "./Section.svelte"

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
			"Draw",
			[
				{
					what: "Place a component",
					mouse: "Choose it in the library, then click. Path components need two clicks: start and end.",
					touch: "Choose it in the library, then tap. Path components need two taps: start and end.",
				},
				{ what: "Wire, polygon", mouse: "Click each corner", touch: "Tap each corner" },
				{
					what: "Finish a wire or polygon",
					mouse: "Click the last point again, or Enter",
					touch: "Tap the last point again",
				},
				{
					what: "Place what you pasted",
					mouse: "Click. Esc removes it again.",
					touch: "It is placed in the middle at once",
				},
				{ what: "Straight wire, diagonal edge of a polygon", mouse: "Hold Ctrl", touch: "" },
				{ what: "Square, circle", mouse: "Hold Ctrl", touch: "" },
				{ what: "Stop", mouse: "Esc", touch: "Tap “Select”" },
			],
		],
		[
			"Select",
			[
				{ what: "One component", mouse: "Click it", touch: "Tap it" },
				{
					what: "One below another",
					mouse: "Click again at the same place. Then it can be dragged, too.",
					touch: "Tap again at the same place. Then it can be dragged, too.",
				},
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
				{
					what: "Turn",
					mouse: "Drag the round handle. It has steps of 15°, hold Shift for any angle.",
					touch: "Drag the round handle. It has steps of 15°.",
				},
				{
					what: "Change the size, or move an end or a corner",
					mouse: "Drag a square handle",
					touch: "Drag a square handle",
				},
				{
					what: "Move a label, voltage or current",
					mouse: "Select the component, then drag the text or its square handles",
					touch: "Select the component, then drag the text or its square handles",
				},
				{ what: "Don't snap to the grid and to other components", mouse: "Hold Shift", touch: "" },
				{
					what: "Erase",
					mouse: "Choose “Erase”, then click the components or drag over them",
					touch: "Choose “Erase”, then tap the components or drag over them",
				},
			],
		],
	]

	type Topic = { what: string; text: string }
	const PROPERTIES: [title: string, topics: Topic[]][] = [
		[
			"Panel",
			[
				{
					what: "Nothing selected",
					text: "It shows the name of the design, the grid and all layers.",
				},
				{
					what: "Several selected",
					text: "It shows what all of them have in common. A change applies to each one.",
				},
				{
					what: "Reset button",
					text: "It appears beside a value that was changed and returns to the default: the global default if there is one, otherwise the usual value.",
				},
			],
		],
		[
			"Component",
			[
				{ what: "Position", text: "In cm with y upwards, like in TikZ." },
				{
					what: "Align, distribute",
					text: "For several components. They are aligned to the one that you click again, or to each other.",
				},
				{ what: "Group", text: "Its members are selected, moved and turned together." },
				{
					what: "Options",
					text: "What the symbol looks like, e.g. the poles at its ends or the number of inputs.",
				},
				{
					what: "Mirror, invert",
					text: "Only for path components. Mirror swaps the two sides of the path, invert swaps start and end of the symbol. The ends of the path stay where they are.",
				},
			],
		],
		[
			"Annotations",
			[
				{ what: "Label, voltage, current", text: "The buttons at the top show or hide them." },
				{
					what: "Text",
					text: "LaTeX code. With the $ button it is a formula, e.g. R_1. Without it, formulas need $ signs, e.g. Load $R_1$.",
				},
			],
		],
		[
			"Layers",
			[
				{
					what: "Order",
					text: "What is higher in the list covers what is below. Drag an entry or use the buttons above the list.",
				},
			],
		],
		[
			"Global defaults",
			[
				{
					what: "What they are",
					text: "Values for all components that don't set their own, e.g. the voltage style or the thickness of all resistors. They are part of the circuit and of the exported code.",
				},
				{
					what: "Document font size",
					text: "Set it to the one of your LaTeX document, so that texts have the right size here.",
				},
			],
		],
	]

	const FILES: [title: string, topics: Topic[]][] = [
		[
			"Save",
			[
				{
					what: "Save file",
					text: "Save your circuit in a file from time to time. The app is still in an early state, and the browser can lose what it keeps, e.g. if you clear its data.",
				},
				{
					what: "Browser tabs",
					text: "Each browser tab has its own circuit. It is still there after you reload or close the tab. “Browser tabs” in the header lists all of them.",
				},
				{
					what: "Undo and redo",
					text: "Reloading forgets the steps. If something seems stuck, reloading can help.",
				},
			],
		],
		[
			"Open",
			[
				{
					what: "Save files",
					text: "“Open” adds the components to the circuit, or replaces it if you tick “Replace the circuit”.",
				},
				{
					what: "CircuiTikZ code",
					text: "“Open” also reads code, from a file or pasted. Its own help shows what it understands.",
				},
			],
		],
		[
			"Copy and paste",
			[
				{
					what: "To other programs",
					text: `The button “Copy” or ${shortcutText("mod+c")} copies the selected components as CircuiTikZ code to the normal clipboard. Paste it into a tikzpicture in any editor, e.g. in Overleaf.`,
				},
				{
					what: "From other programs",
					text: `Copy CircuiTikZ code anywhere, then use the button “Paste” or ${shortcutText("mod+v")} on the canvas. Some browsers ask for a permission if you use the button.`,
				},
				{
					what: "Between circuits",
					text: "It also works between tabs, windows, browsers and the desktop app. A component gets a new name if its name is already taken, e.g. R1_2.",
				},
			],
		],
		[
			"Export",
			[
				{
					what: "CircuiTikZ code",
					text: "For your LaTeX document, which needs the package circuitikz. You can open the code here again.",
				},
				{ what: "SVG", text: "A picture for everything else, in light or dark colors." },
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

{#snippet topics(sections: [title: string, topics: Topic[]][])}
	{#each sections as [title, list] (title)}
		<Section {title}>
			<dl class="divide-y">
				{#each list as { what, text } (what)}
					<div class="grid gap-x-4 px-3 py-1.5 sm:grid-cols-[1fr_3fr]">
						<dt class="text-muted-foreground">{what}</dt>
						<dd>{text}</dd>
					</div>
				{/each}
			</dl>
		</Section>
	{/each}
{/snippet}

<Dialog id="helpModal" title="Help" bind:isOpen class="h-full max-w-6xl">
	<Tabs.Root class="min-h-0 flex-1 gap-3" value="start">
		<Tabs.List class="w-full shrink-0">
			<Tabs.Trigger value="start">Mouse and touch</Tabs.Trigger>
			<Tabs.Trigger value="shortcuts">Shortcuts</Tabs.Trigger>
			<Tabs.Trigger value="properties">Properties</Tabs.Trigger>
			<Tabs.Trigger value="files">Files</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content value="start" class="min-h-0 overflow-y-auto pr-1">
			{#each ACTIONS as [title, actions] (title)}
				<Section {title}>
					<table class="w-full table-fixed">
						<thead>
							<tr class="border-b text-left text-xs *:px-3 *:py-1 *:font-medium">
								<th class="w-1/4"><span class="sr-only">What</span></th>
								<th>Mouse and keyboard</th>
								<th class="w-1/3">Touch</th>
							</tr>
						</thead>
						<tbody class="divide-y">
							{#each actions as { what, mouse, touch } (what)}
								<tr class="align-top *:px-3 *:py-1.5">
									<td class="text-muted-foreground">{what}</td>
									<td>{mouse}</td>
									<td>{touch || "–"}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</Section>
			{/each}
		</Tabs.Content>
		<Tabs.Content value="shortcuts" class="min-h-0 overflow-y-auto pr-1">
			<div class="gap-4 md:columns-2">
				{#each SHORTCUTS as [title, list] (title)}
					<Section {title}>
						<dl class="divide-y">
							{#each list as { name, shortcuts } (name)}
								<div class="flex items-center justify-between gap-3 px-3 py-1.5">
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
					</Section>
				{/each}
			</div>
		</Tabs.Content>
		<Tabs.Content value="properties" class="min-h-0 overflow-y-auto pr-1">
			{@render topics(PROPERTIES)}
		</Tabs.Content>
		<Tabs.Content value="files" class="min-h-0 overflow-y-auto pr-1">
			{@render topics(FILES)}
		</Tabs.Content>
	</Tabs.Root>
</Dialog>
