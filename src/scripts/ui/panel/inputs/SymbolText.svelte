<script lang="ts">
	import { effective, type InputProps } from "./input"
	import Row from "./Row.svelte"
	import TextField from "./TextField.svelte"

	let { rows, change, finish }: InputProps<"symbolText"> = $props()
</script>

<Row
	label={rows[0].label}
	tooltip={rows[0].tooltip}
	isSet={rows.some(({ value }) => value !== null)}
	reset={() => {
		change((row) => row.set(null))
		finish()
	}}>
	<TextField
		trims
		label={rows[0].label}
		text={rows.every((row) => effective(row) === effective(rows[0])) ? effective(rows[0]) : null}
		problemOf={rows[0].problem}
		change={(text) => change((row) => row.set(text === row.inherited ? null : text))}
		{finish} />
</Row>
