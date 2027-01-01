<script lang="ts">
	let { name, size = 20, isTurned = false }: { name: string; size?: number; isTurned?: boolean } = $props()
</script>

<span class={["icon shrink-0", isTurned && "rotate-90"]} style:font-size="{size}px" aria-hidden="true">{name}</span>
