<script lang="ts">
	import Icon from "../components/Icon.svelte"
	import { Button } from "../components/button"

	/** A warning at the bottom of the window. It blocks nothing and stays until it is closed. */
	let message = $state("")
	export const show = (text: string) => void (message = text)
</script>

<!-- always there: screen readers only tell what changes in it -->
<div class="fixed inset-x-4 bottom-4 z-50 flex justify-center empty:hidden" role="alert">
	{#if message}
		<div class="bg-popover flex max-w-xl items-start gap-3 rounded-lg border border-amber-500 p-3 shadow-lg">
			<span class="text-amber-600 dark:text-amber-400"><Icon name="warning" /></span>
			<p class="flex-1">{message}</p>
			<Button variant="ghost" size="icon-xs" aria-label="Close" onclick={() => (message = "")}>
				<Icon name="close" size={20} />
			</Button>
		</div>
	{/if}
</div>
