<script lang="ts">
	import type { LibraryComponent, LibraryPreset } from "../../ctikz/library"
	import { createThumbnail } from "../thumbnail"

	interface Props {
		symbol: LibraryComponent
		preset?: LibraryPreset
		/** Is switched on */
		option?: string
		/** Fills the space around it, with thin lines. Otherwise it is scaled as a whole to its width, up to a height. */
		isSmall?: boolean
	}
	let { symbol, preset, option, isSmall = false }: Props = $props()
</script>

<span
	class={[
		"block w-full *:w-full *:overflow-visible",
		isSmall ? "h-full *:h-full [&_*]:[stroke-width:1px]" : "*:h-auto *:max-h-(--symbol-height)",
	]}
	{@attach (element) => {
		const { node } = createThumbnail(symbol, preset, option, isSmall)
		element.append(node)
		return () => node.remove()
	}}></span>
