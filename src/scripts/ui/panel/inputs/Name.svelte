<script lang="ts">
	import { type InputProps, shared } from "./input"
	import Row from "./Row.svelte"
	import TextField from "./TextField.svelte"

	let { rows, change, finish }: InputProps<"name"> = $props()
</script>

<Row label="Name" tooltip={rows[0].tooltip}>
	<TextField
		label={rows[0].label}
		text={shared(rows, null)}
		problemOf={(text) =>
			rows.length === 1 ? rows[0].problem(text)
			: text === "" ? ""
			: "Several components can't have the same name."}
		change={(text) => change((row) => row.set(text))}
		{finish} />
</Row>
