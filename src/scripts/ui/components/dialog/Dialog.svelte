<script lang="ts">
	import { BitsConfig, Dialog, Tooltip } from "bits-ui"
	import type { Snippet } from "svelte"
	import { cn } from "../cn"
	import IconButton from "../IconButton.svelte"

	interface Props {
		id: string
		isOpen: boolean
		title: Snippet | string
		/** Below the title */
		description?: Snippet
		/** Stays visible while the content is scrolled, as the title does */
		footer?: Snippet
		/** E.g. its width */
		class?: string
		/** The dialog itself otherwise */
		focus?: () => HTMLElement | null | undefined
		onclose?: () => void
		children: Snippet
	}
	let {
		id,
		isOpen = $bindable(),
		title,
		description,
		footer,
		class: className,
		focus,
		onclose,
		children,
	}: Props = $props()
	let content = $state<HTMLElement | null>(null)
</script>

<BitsConfig defaultPortalTo="#overlays">
	<Tooltip.Provider delayDuration={600}>
		<Dialog.Root bind:open={isOpen} onOpenChangeComplete={(open) => !open && onclose?.()}>
			<Dialog.Portal>
				<Dialog.Overlay
					class="data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 fixed inset-0 z-50 bg-black/40 duration-100" />
				<Dialog.Content
					{id}
					bind:ref={content}
					class={cn(
						"bg-popover text-popover-foreground data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border shadow-xl outline-none duration-100",
						className
					)}
					onOpenAutoFocus={(event) => {
						event.preventDefault()
						const element = focus?.() ?? content
						element?.focus()
					}}>
					<div class="flex shrink-0 items-start gap-2 border-b py-2.5 pr-2.5 pl-5">
						<div class="flex min-h-8 flex-1 flex-col justify-center">
							<Dialog.Title class="text-base leading-snug font-semibold">
								{#if typeof title === "string"}{title}{:else}{@render title()}{/if}
							</Dialog.Title>
							{#if description}
								<Dialog.Description class="text-muted-foreground">
									{@render description()}
								</Dialog.Description>
							{/if}
						</div>
						<IconButton label="Close" icon="close" onclick={() => (isOpen = false)} />
					</div>
					<div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-4">{@render children()}</div>
					{#if footer}
						<div class="bg-panel flex shrink-0 flex-wrap items-center gap-2 border-t px-5 py-3">
							{@render footer()}
						</div>
					{/if}
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	</Tooltip.Provider>
</BitsConfig>
