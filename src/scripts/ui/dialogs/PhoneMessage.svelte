<script lang="ts">
	import type { Settings } from "../../state/settings"
	import { Button } from "../components/button"
	import Dialog from "../components/dialog/Dialog.svelte"

	/** Says once on a phone that the app is made for larger screens */
	let { settings }: { settings: Settings } = $props()

	/** Of the screen, not of the window: a small window on a computer and a tablet upright are fine */
	const SMALLEST_TABLET = 600
	const isPhone =
		window.matchMedia("(pointer: coarse)").matches &&
		Math.min(window.screen.width, window.screen.height) < SMALLEST_TABLET

	let isOpen = $state(false)
	export const showOnPhone = () => void (isOpen = isPhone && !settings.phoneMessageSeen)
</script>

<Dialog
	id="phoneMessage"
	title="Made for larger screens"
	bind:isOpen
	class="max-w-md"
	onclose={() => (settings.phoneMessageSeen = true)}>
	<p>
		CircuiTi<i class="font-serif">k</i>Z Designer is made for computers and tablets. On a phone, there is little
		room to draw, and some things are hard to reach.
	</p>
	{#snippet footer()}
		<Button class="ml-auto" onclick={() => (isOpen = false)}>Continue anyway</Button>
	{/snippet}
</Dialog>
