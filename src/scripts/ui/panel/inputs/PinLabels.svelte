<script lang="ts">
	import { pinTextProblem, pinTitle } from "../../../ctikz/pinLabels"
	import type { InputProps } from "./input"
	import { labelOf, withPart } from "./pins"
	import SymbolText from "./SymbolText.svelte"

	let { rows, change, finish }: InputProps<"pinLabels"> = $props()
	/** The pins that all components have. They can change, e.g. with the number of inputs. */
	const pins = $derived(rows[0].pins.filter((pin) => rows.every((row) => row.pins.includes(pin))))
</script>

<div>
	{#each pins as pin (pin)}
		<SymbolText
			label={pinTitle(pin)}
			labels={rows.map((row) => labelOf(row, pin))}
			problemOf={pinTextProblem}
			isPin
			set={(part, value) => change((row) => row.set(withPart(row, pin, part, value)))}
			{finish} />
	{/each}
</div>
