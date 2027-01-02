<script lang="ts">
	import { textProblem } from "../../../ctikz/latexText"
	import { pinTitle } from "../../../ctikz/pinLabels"
	import type { InputProps } from "./input"
	import { labelOf, withPart } from "./pins"
	import IconButton from "../../components/IconButton.svelte"
	import TextField from "./TextField.svelte"

	let { rows, change, finish, showPin }: InputProps<"pinLabels"> = $props()
	/** The pins that all components have. They can change, e.g. with the number of inputs. */
	const pins = $derived(rows[0].pins.filter((pin) => rows.every((row) => row.pins.includes(pin))))
	const PARTS = [
		{ part: "clock", symbol: "▷", name: "Clock input" },
		{ part: "negated", symbol: "○", name: "Negated" },
	] as const
	const labels = $derived(new Map(pins.map((pin) => [pin, rows.map((row) => labelOf(row, pin))])))
	const textOf = (pin: string) => {
		const [first, ...others] = labels.get(pin)
		return others.every(({ text }) => text === first.text) ? first.text : null
	}
	const isOn = (pin: string, part: "clock" | "negated") => labels.get(pin).every((label) => label[part])

	/** The rows with the mouse and the focus. The mouse comes first. */
	let hovered = $state<string | null>(null)
	let focused = $state<string | null>(null)
	$effect(() => {
		const pin = hovered ?? focused
		showPin?.(pins.includes(pin) ? pin : null)
	})
	$effect(() => () => showPin?.(null))
</script>

<table class="w-full" aria-label="Pins">
	<thead class="text-muted-foreground text-left text-xs">
		<tr>
			<th class="w-px pr-2 pb-1 pl-1 font-normal">Pin</th>
			<th class="pb-1 font-normal">Text</th>
			<th class="w-10 pb-1 text-center font-normal">Clock</th>
			<th class="w-10 pb-1 text-center font-normal">Neg.</th>
		</tr>
	</thead>
	<tbody>
		{#each pins as pin (pin)}
			<tr
				class={{ "bg-accent": hovered === pin }}
				onpointerenter={() => (hovered = pin)}
				onpointerleave={() => (hovered = null)}
				onfocusin={() => (focused = pin)}
				onfocusout={() => (focused = null)}>
				<td class="text-muted-foreground rounded-l-md pr-2 pl-1 whitespace-nowrap">
					{pinTitle(pin).replace(/^Pin /, "")}
				</td>
				<td class="py-0.5 pr-1">
					<TextField
						trims
						label="Text of {pinTitle(pin).toLowerCase()}"
						text={textOf(pin)}
						problemOf={textProblem}
						change={(text) => change((row) => row.set(withPart(row, pin, "text", text)))}
						{finish} />
				</td>
				{#each PARTS as { part, symbol, name } (part)}
					<td class="text-center">
						<IconButton
							label="{name}, {pinTitle(pin).toLowerCase()}"
							size="icon-sm"
							side="left"
							pressed={isOn(pin, part)}
							onclick={() => {
								change((row) => row.set(withPart(row, pin, part, !isOn(pin, part))))
								finish()
							}}>
							{symbol}
						</IconButton>
					</td>
				{/each}
			</tr>
		{/each}
	</tbody>
</table>
