<script module lang="ts">
	export type Annotation = "label" | "voltage" | "current"

	const ANNOTATIONS: readonly { kind: Annotation; name: string; first: string }[] = [
		{ kind: "label", name: "Label", first: "$X$" },
		{ kind: "voltage", name: "Voltage", first: "$v$" },
		{ kind: "current", name: "Current", first: "$i$" },
	]
</script>

<script lang="ts">
	import type { SvelteMap } from "svelte/reactivity"
	import type { RowOf } from "./inputs/input"
	import type { PanelState } from "./panelState.svelte"
	import Rows from "./Rows.svelte"

	interface Props {
		panel: PanelState
		/** The texts of what was switched off, in the order of the components */
		hidden: SvelteMap<Annotation, string[]>
	}
	/** What is drawn beside a component. It is there as soon as it has a text, so a button sets or removes the text. */
	let { panel, hidden }: Props = $props()

	const textRow = (kind: Annotation) => panel.rows.find(({ rows }) => rows[0].id === `${kind}:label`)
	const textsOf = (kind: Annotation) =>
		((textRow(kind)?.rows ?? []) as RowOf<"labelText">[]).map(({ value }) => value)
	/** The one whose inputs have the focus. It stays while its text is empty, to type another one. */
	let typing = $state<Annotation | null>(null)
	const isOn = (kind: Annotation) => typing === kind || textsOf(kind).some((text) => text !== "")
	const offered = $derived(ANNOTATIONS.filter(({ kind }) => textRow(kind)))

	function toggle(kind: Annotation, first: string) {
		const row = textRow(kind)
		const before = hidden.get(kind)
		const texts = textsOf(kind)
		typing = null
		const next = isOn(kind) ? texts.map(() => "") : texts.map((_, i) => before?.[i] || first)
		if (isOn(kind)) hidden.set(kind, texts)
		panel.change(row, (each) => (each as RowOf<"labelText">).set(next[row.rows.indexOf(each)]))
		panel.finish()
	}
</script>

<div class="flex gap-1.5" role="group" aria-label="What is shown">
	{#each offered as { kind, name, first } (kind)}
		<button
			type="button"
			aria-pressed={isOn(kind)}
			class={[
				"focus-visible:ring-ring/50 h-8 flex-1 rounded-md border outline-none focus-visible:ring-3",
				isOn(kind) ?
					"bg-primary text-primary-foreground border-primary hover:bg-primary/85"
				:	"border-input bg-background hover:bg-accent",
			]}
			onclick={() => toggle(kind, first)}>
			{name}
		</button>
	{/each}
</div>
{#each offered.filter(({ kind }) => isOn(kind)) as { kind, name } (kind)}
	<div
		class="pt-4"
		onfocusin={() => (typing = kind)}
		onfocusout={({ currentTarget, relatedTarget }) => {
			if (!currentTarget.contains(relatedTarget as Node | null)) typing = null
		}}>
		<Rows {panel} title={name} rows={panel.rows.filter((row) => row.category === kind)} />
	</div>
{:else}
	<p class="text-muted-foreground pt-4">Nothing is shown. Switch on what the component should have.</p>
{/each}
