<script lang="ts">
	import { toHex, toXcolor } from "../../../ctikz/color"
	import { effective, type InputProps } from "./input"
	import ColorPicker from "./ColorPicker.svelte"
	import Row from "./Row.svelte"

	let { rows, change, finish }: InputProps<"defaultColor"> = $props()
	const isSet = $derived(rows.some(({ value }) => value !== null))
	const hex = $derived(toHex(effective(rows[0])) ?? "#000000")
</script>

<Row
	label={rows[0].label}
	tooltip={rows[0].tooltip}
	{isSet}
	reset={() => {
		change((row) => row.set(null))
		finish()
	}}>
	<ColorPicker
		label={rows[0].label}
		color={isSet ? hex : null}
		text="default"
		fallback={hex}
		change={(color) => change((row) => row.set(toXcolor(color)))}
		{finish} />
</Row>
