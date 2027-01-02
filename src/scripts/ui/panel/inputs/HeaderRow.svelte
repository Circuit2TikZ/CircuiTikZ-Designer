<script lang="ts">
	import Header from "./Header.svelte"
	import type { InputProps } from "./input"

	let { rows }: InputProps<"header"> = $props()
</script>

<Header label={rows[0].label} />
