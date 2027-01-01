<script lang="ts">
	import type { LibraryComponent, LibraryPreset } from "../../ctikz/library"
	import { createThumbnail } from "../thumbnail"

	interface Props {
		symbol: LibraryComponent
		preset?: LibraryPreset
		/** Keeps the lines visible if the symbol is shown much smaller */
		isSmall?: boolean
	}
	let { symbol, preset, isSmall = false }: Props = $props()
</script>

<span
	class={[
		"flex h-full w-full items-center justify-center overflow-hidden *:max-h-full *:max-w-full",
		isSmall && "[&_*]:[stroke-width:1px] [&_*]:[vector-effect:non-scaling-stroke]",
	]}
	{@attach (element) => {
		const { node } = createThumbnail(symbol, preset)
		element.append(node)
		return () => node.remove()
	}}></span>
