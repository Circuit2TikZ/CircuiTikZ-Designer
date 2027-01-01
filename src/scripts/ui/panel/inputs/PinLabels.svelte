<script lang="ts">
	import { textProblem } from "../../../ctikz/latexText"
	import { pinTitle } from "../../../ctikz/pinLabels"
	import type { InputProps } from "./input"
	import { labelOf, withPart } from "./pins"
	import IconButton from "../../components/IconButton.svelte"
	import TextField from "./TextField.svelte"

	let { rows, change, finish }: InputProps<"pinLabels"> = $props()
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
</script>

<table class="w-full" aria-label="Pins">
	<thead class="text-muted-foreground text-left text-xs">
		<tr>
			<th class="w-12 pb-1 font-normal">Pin</th>
			<th class="pb-1 font-normal">Text</th>
			<th class="w-10 pb-1 text-center font-normal">Clock</th>
			<th class="w-10 pb-1 text-center font-normal">Neg.</th>
		</tr>
	</thead>
	<tbody>
		{#each pins as pin (pin)}
			<tr>
				<td class="text-muted-foreground">{pinTitle(pin).replace(/^Pin /, "")}</td>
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
