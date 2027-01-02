<script lang="ts">
	import type { App } from "../../commands/app"
	import { moveOneStep } from "../../commands/order"
	import { type AnyComponent, isLine, symbolOf, titleOf } from "../../model/kinds/components"
	import Icon from "../components/Icon.svelte"
	import IconButton from "../components/IconButton.svelte"
	import Thumbnail from "../components/Thumbnail.svelte"
	import Layer from "./Layer.svelte"
	import type { LayersState } from "./layersState.svelte"

	interface Props {
		app: App
		layers: LayersState
		component: AnyComponent
		isFront: boolean
		isBack: boolean
		/** In how many groups it is */
		depth?: number
	}
	let { app, layers, component, isFront, isBack, depth = 0 }: Props = $props()

	/** Of the ones without a symbol */
	const ICONS: Partial<Record<AnyComponent["kind"], string>> = {
		group: "folder",
		wire: "polyline",
		rect: "rectangle",
		ellipse: "circle",
		polygon: "pentagon",
		path: "horizontal_rule",
		unknown: "question_mark",
	}
	const id = $derived(component.id)
	const members = $derived(component.kind === "group" ? component.members : null)
	const isSelected = $derived(layers.selected.has(id))
	/** What the selection box would change: whether it is selected afterwards, otherwise null */
	const change = $derived.by(() => {
		const isPlanned = layers.planned?.has(id) ?? isSelected
		return isPlanned === isSelected ? null : isPlanned
	})
	const isOpen = $derived(layers.openGroups.has(id))
	// the entry of the library: the thumbnail is only drawn again if it is another one
	const symbol = $derived(
		component.kind === "node" || (component.kind === "path" && !isLine(component)) ? symbolOf(component) : null
	)
	/** What tells it apart from others of its kind */
	const text = $derived.by(() => {
		const { name, label, text } = component as {
			name?: string
			label?: { value: string }
			text?: { text: string }
		}
		return name || label?.value.replace(/\\(mathrm|text)|[{}$\\]/g, "") || text?.text || ""
	})
	// a layer that disappears under the mouse gets no pointerleave, e.g. if its component is deleted
	$effect(() => {
		const own = id
		return () => layers.leave(own)
	})
	const step = (direction: 1 | -1) =>
		app.editor.step(() => moveOneStep(app.editor.document, [component.id], direction))

	function dragOver(event: DragEvent & { currentTarget: HTMLElement }) {
		const { top, height } = event.currentTarget.getBoundingClientRect()
		// the front one is at the top
		if (layers.dragOver(id, event.clientY < top + height / 2 ? 1 : -1)) event.preventDefault()
	}
</script>

<li>
	<div
		role="presentation"
		draggable="true"
		onpointerenter={() => layers.enter(id)}
		onpointerleave={() => layers.leave(id)}
		ondragstart={({ dataTransfer }) => {
			layers.dragged = id
			dataTransfer.effectAllowed = "move"
		}}
		ondragover={dragOver}
		ondragend={() => layers.endDrag()}
		ondrop={(event) => {
			event.preventDefault()
			layers.drop()
		}}
		class={[
			"group/layer flex h-8 items-center rounded-md pr-1",
			change === true ? "bg-planned"
			: change === false ? "inset-ring-planned inset-ring-2"
			: isSelected ? "bg-primary text-primary-foreground"
			: "hover:bg-accent",
			layers.dragged === id && "opacity-40",
			layers.target?.id === id &&
				(layers.target.side === 1 ? "shadow-[0_-2px_0_var(--ring)]" : "shadow-[0_2px_0_var(--ring)]"),
		]}
		style:padding-left="{depth * 18 + 2}px">
		{#if members}
			<button
				class="flex size-6 items-center justify-center"
				aria-label="Members of the group"
				aria-expanded={isOpen}
				onclick={() => (isOpen ? layers.openGroups.delete(id) : layers.openGroups.add(id))}>
				<Icon name={isOpen ? "expand_more" : "chevron_right"} size={22} />
			</button>
		{:else}
			<span class="w-6"></span>
		{/if}
		<button
			class="flex h-full min-w-0 flex-1 items-center gap-2 text-left -outline-offset-2"
			aria-pressed={isSelected}
			onclick={(event) => layers.select(id, event.ctrlKey || event.metaKey || event.shiftKey)}>
			<span
				class="flex h-5 w-7 shrink-0 items-center justify-center"
				style:--default-stroke-color={isSelected && change === null ? "var(--primary-foreground)" : undefined}>
				{#if symbol}
					<Thumbnail {symbol} isSmall />
				{:else}
					<Icon name={ICONS[component.kind]} size={22} />
				{/if}
			</span>
			<span class="truncate">{titleOf(component)}</span>
			<span class="truncate text-xs opacity-70">{text}</span>
		</button>
		<!-- always visible with touch, where nothing hovers -->
		<span
			class={[
				"flex",
				!isSelected && "pointer-fine:not-group-hover/layer:not-group-focus-within/layer:opacity-0",
			]}>
			<IconButton
				label="Move forward"
				icon="keyboard_arrow_up"
				size="icon-xs"
				side="top"
				disabled={isFront}
				onclick={() => step(1)} />
			<IconButton
				label="Move backward"
				icon="keyboard_arrow_down"
				size="icon-xs"
				side="top"
				disabled={isBack}
				onclick={() => step(-1)} />
		</span>
	</div>
	{#if members && isOpen}
		<ul class="list-none space-y-px pt-px">
			{#each members.toReversed() as member, i (member.id)}
				<Layer
					{app}
					{layers}
					component={member as AnyComponent}
					isFront={i === 0}
					isBack={i === members.length - 1}
					depth={depth + 1} />
			{/each}
		</ul>
	{/if}
</li>
