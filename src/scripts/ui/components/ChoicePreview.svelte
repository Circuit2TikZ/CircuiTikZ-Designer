<script lang="ts" generics="Key">
	import type { Preview } from "../choicePreviews"

	interface Props {
		preview: Preview<Key>
		/** Undefined shows nothing, but keeps the place */
		key: Key | undefined
		/** For the closed dropdown */
		isSmall?: boolean
	}
	/** A small picture of an entry of a dropdown */
	let { preview, key, isSmall = false }: Props = $props()
</script>

<span
	class={["block shrink-0", isSmall ? "h-5 w-9 empty:hidden" : "my-0.5 h-7 w-12"]}
	aria-hidden="true"
	{@attach (element) => {
		const node = key === undefined ? null : preview(key)?.node
		// the class keeps the lists from making it as small as their icons
		node?.classList.add("size-full", "overflow-visible")
		if (node) element.append(node)
		return () => node?.remove()
	}}></span>
