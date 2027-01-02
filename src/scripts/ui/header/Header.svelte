<script module lang="ts">
	/** The dialogs that only the header opens */
	export type HeaderDialog = "defaults" | "tabs" | "help" | "about"
</script>

<script lang="ts">
	import { BitsConfig, Tooltip } from "bits-ui"
	import { createSubscriber } from "svelte/reactivity"
	import { version } from "../../../../package.json"
	import logo from "../../../icons/favicon.svg"
	import type { App } from "../../commands/app"
	import { type Command, commands, runCommand } from "../../commands/commands"
	import type { Settings } from "../../state/settings"
	import { Button } from "../components/button"
	import * as DropdownMenu from "../components/dropdown-menu"
	import Icon from "../components/Icon.svelte"
	import IconButton from "../components/IconButton.svelte"

	let { app, settings, open }: { app: App; settings: Settings; open: (dialog: HeaderDialog) => void } = $props()

	const subscribe = createSubscriber((update) => settings.subscribe(update))
	const isDark = $derived.by(() => {
		subscribe()
		return settings.darkMode
	})

	type CommandButton = { id: string; text: string; command: Command }
	const files: CommandButton[] = [
		{ id: "loadButton", text: "Open", command: commands.open },
		{ id: "saveButton", text: "Save", command: commands.save },
	]
	const exports: CommandButton[] = [
		{ id: "exportCircuiTikZButton", text: "CircuiTikZ", command: commands.exportTikz },
		{ id: "exportSVGButton", text: "SVG", command: commands.exportSvg },
	]
	/** One button each, or a menu on a small screen */
	const others = $derived([
		{ id: "globalDefaultsButton", name: "Global defaults", icon: "tune", run: () => open("defaults") },
		{ id: "tabsButton", name: "Browser tabs", icon: "tab_group", run: () => open("tabs") },
		{
			id: "themeButton",
			name: isDark ? "Light theme" : "Dark theme",
			icon: isDark ? "light_mode" : "dark_mode",
			run: () => (settings.darkMode = !settings.darkMode),
		},
		{ id: "helpButton", name: "Help", icon: "help", run: () => open("help") },
		{ id: "aboutButton", name: "About", icon: "info", run: () => open("about") },
	])
</script>

{#snippet commandButtons(buttons: CommandButton[])}
	{#each buttons as { id, text, command } (id)}
		<IconButton
			{id}
			label={command.name}
			icon={command.icon}
			shortcut={command.shortcuts?.[0]}
			size="sm"
			class="text-[1rem]"
			onclick={() => runCommand(app, command)}>
			<span class="max-[1040px]:hidden">{text}</span>
		</IconButton>
	{/each}
{/snippet}

<BitsConfig defaultPortalTo="#overlays">
	<Tooltip.Provider delayDuration={600}>
		<div class="bg-panel flex h-full items-center gap-1 border-b px-3">
			<a href="." class="text-foreground mr-2 flex items-center gap-2 whitespace-nowrap no-underline">
				<img src={logo} alt="" class="size-6" />
				<span class="text-[1.1875rem] font-semibold max-[720px]:hidden">
					CircuiTi<i class="font-serif">k</i>Z Designer
				</span>
				<span class="text-muted-foreground text-xs max-[1040px]:hidden">v{version}</span>
			</a>
			{@render commandButtons(files)}
			<div class="bg-border mx-1 h-5 w-px"></div>
			<span class="text-muted-foreground pl-1 max-[1040px]:hidden">Export</span>
			{@render commandButtons(exports)}
			<div class="flex-1"></div>
			<div class="flex items-center gap-1 max-[720px]:hidden">
				{#each others as { id, name, icon, run } (id)}
					<IconButton {id} label={name} {icon} onclick={run} />
				{/each}
			</div>
			<div class="min-[720px]:hidden">
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost" size="icon" aria-label="More">
								<Icon name="menu" />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="w-52">
						{#each others as { id, name, icon, run } (id)}
							<DropdownMenu.Item onSelect={run} class="gap-3 py-2">
								<Icon name={icon} />{name}
							</DropdownMenu.Item>
						{/each}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		</div>
	</Tooltip.Provider>
</BitsConfig>
