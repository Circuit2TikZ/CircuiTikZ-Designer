<script lang="ts" generics="T = never">
	import { Tooltip as TooltipPrimitive } from "bits-ui"

	// it only has text, and must not keep the mouse from what it covers
	let {
		open = $bindable(false),
		disableHoverableContent = true,
		...restProps
	}: TooltipPrimitive.RootProps<T> = $props()
</script>

<TooltipPrimitive.Root bind:open {disableHoverableContent} {...restProps} />
