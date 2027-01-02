<script lang="ts">
	import { Select as SelectPrimitive } from "bits-ui"
	import Icon from "../Icon.svelte"
	import { cn, type WithoutChildrenOrChild } from "../cn"

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<SelectPrimitive.ScrollDownButtonProps> = $props()
</script>

<SelectPrimitive.ScrollDownButton
	bind:ref
	data-slot="select-scroll-down-button"
	class={cn(
		"bg-popover z-10 flex cursor-default items-center justify-center py-1 [&_svg:not([class*='size-'])]:size-4",
		className
	)}
	{...restProps}>
	<Icon name="expand_more" size={20} />
</SelectPrimitive.ScrollDownButton>
