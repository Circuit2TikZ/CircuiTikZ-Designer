<script lang="ts">
	import type { Snippet } from "svelte"
	import { Button } from "./button"
	import * as Tooltip from "./tooltip"
	import Icon from "./Icon.svelte"
	import { shortcutText } from "./shortcutText"

	interface Props {
		id?: string
		label: string
		icon?: string
		/** By 90° */
		isTurned?: boolean
		shortcut?: string
		/** Undefined if it isn't a toggle button */
		pressed?: boolean
		disabled?: boolean
		side?: "top" | "bottom" | "left" | "right"
		size?: "icon" | "icon-sm" | "icon-xs" | "sm"
		class?: string
		onclick: (event: MouseEvent) => void
		children?: Snippet
	}
	let {
		id,
		label,
		icon,
		isTurned,
		shortcut,
		pressed,
		disabled,
		side = "bottom",
		size = "icon",
		class: classes = "",
		onclick,
		children,
	}: Props = $props()
</script>

<Tooltip.Root>
	<Tooltip.Trigger {id}>
		{#snippet child({ props })}
			<Button
				{...props}
				variant={pressed ? "default" : "ghost"}
				{size}
				{disabled}
				aria-label={label}
				aria-pressed={pressed}
				class={classes}
				{onclick}>
				{#if icon}<Icon
						name={icon}
						{isTurned}
						size={size === "icon-xs" ? 16
						: size === "icon" ? 20
						: 18} />{/if}
				{@render children?.()}
			</Button>
		{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Content {side} sideOffset={4} collisionPadding={8}>
		{label}{#if shortcut}<span class="opacity-60">{shortcutText(shortcut)}</span>{/if}
	</Tooltip.Content>
</Tooltip.Root>
