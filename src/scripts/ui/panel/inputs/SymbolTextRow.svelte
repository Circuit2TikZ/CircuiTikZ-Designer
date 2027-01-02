<script lang="ts">
	import { effective, type InputProps } from "./input"
	import SymbolText from "./SymbolText.svelte"

	let { rows, change, finish }: InputProps<"symbolText"> = $props()
</script>

<SymbolText
	label={rows[0].label}
	tooltip={rows[0].tooltip}
	labels={rows.map((row) => ({ text: effective(row), clock: false, negated: false }))}
	problemOf={rows[0].problem}
	set={(_, text) => change((row) => row.set(text === row.inherited ? null : (text as string)))}
	{finish} />
