<script lang="ts">
	import { onDestroy } from "svelte"
	import { recentColors } from "../../recentColors.svelte"
	import { fieldClass } from "./input"
	import * as Popover from "../../components/popover"
	import Icon from "../../components/Icon.svelte"

	interface Props {
		label: string
		/** As #rrggbb. Null if nothing is set, or if the components have different colors. */
		color: string | null
		/** What is shown instead of a color */
		text: string
		/** The color that is drawn without one */
		fallback?: string
		change: (color: string) => void
		finish: () => void
	}
	let { label, color, text, fallback, change, finish }: Props = $props()

	// the colors that xcolor has names for, and lighter ones
	const COLORS = [
		"#000000",
		"#404040",
		"#808080",
		"#bfbfbf",
		"#ffffff",
		"#ff0000",
		"#ff8000",
		"#ffff00",
		"#00ff00",
		"#008080",
		"#00ffff",
		"#0000ff",
		"#800080",
		"#ff00ff",
		"#ffbfbf",
		"#bf8040",
	]
	const shown = $derived(color ?? fallback)

	/** Not each step of a drag is remembered, only the last one */
	let picked: string | null = null
	/** Added when it closes: nothing moves while the user chooses */
	let used: string[] = []
	function remember() {
		if (picked) used.push(picked)
		picked = null
	}
	function pick(color: string) {
		picked = color
		change(color)
	}
	function save() {
		remember()
		used.forEach((color) => recentColors.add(color))
		used = []
	}
	function close() {
		save()
		finish()
	}
	// e.g. if something else is selected while it is open
	onDestroy(save)
</script>

{#snippet swatches(colors: readonly string[])}
	<div class="grid grid-cols-8 gap-1">
		{#each colors as each (each)}
			<button
				class={[
					"focus-visible:ring-ring size-5 rounded-sm border outline-none focus-visible:ring-2",
					each === color && "ring-primary ring-2",
				]}
				style:background={each}
				aria-label={each}
				onclick={() => {
					pick(each)
					remember()
					finish()
				}}></button>
		{/each}
	</div>
{/snippet}

<Popover.Root
	onOpenChange={(isOpen) => {
		if (isOpen) recentColors.update()
		else close()
	}}>
	<Popover.Trigger
		class="border-input bg-background hover:bg-accent focus-visible:ring-ring/50 flex h-7 w-full items-center gap-2 rounded-md border px-1.5 outline-none focus-visible:ring-3"
		aria-label="{label}: {color ?? text}">
		<span
			class="size-4 shrink-0 rounded-sm border bg-[repeating-conic-gradient(#aaa_0_25%,#fff_0_50%)] bg-size-[8px_8px]"
			style:background={shown}></span>
		<span class={["flex-1 truncate text-left", color === null && "text-muted-foreground"]}>{color ?? text}</span>
		<Icon name="expand_more" size={20} />
	</Popover.Trigger>
	<!-- Not modal -->
	<Popover.Content class="w-56 gap-3 p-3" align="start" trapFocus={false}>
		{@render swatches(COLORS)}
		{#if recentColors.list.length > 0}
			<div role="group" aria-label="Recently used">
				<div class="text-muted-foreground pb-1 text-xs">Recently used</div>
				{@render swatches(recentColors.list)}
			</div>
		{/if}
		<div class="flex items-center gap-2">
			<input
				class="border-input h-7 w-10 shrink-0 rounded-md border bg-transparent p-0.5"
				type="color"
				aria-label="Any color"
				value={shown ?? "#000000"}
				oninput={({ currentTarget }) => pick(currentTarget.value)} />
			<input
				class={[fieldClass, "font-mono text-xs"]}
				aria-label="Color code"
				placeholder="#2f586e"
				value={color ?? ""}
				onchange={({ currentTarget }) => {
					const digits = currentTarget.value.trim().replace(/^#/, "").toLowerCase()
					// "123" is short for "112233"
					if (/^([0-9a-f]{3}){1,2}$/.test(digits)) {
						pick("#" + (digits.length === 3 ? digits.replace(/./g, "$&$&") : digits))
					}
					currentTarget.value = color ?? ""
				}} />
		</div>
	</Popover.Content>
</Popover.Root>
