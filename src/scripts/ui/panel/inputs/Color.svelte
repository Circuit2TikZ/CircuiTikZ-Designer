<script lang="ts">
	import { type Color, hexColor } from "../../../model/color"
	import type { InputProps } from "./input"
	import ColorPicker from "./ColorPicker.svelte"
	import Row from "./Row.svelte"

	// Picking a color sets it, the reset button returns to the default. No checkbox.
	let { rows, change, finish }: InputProps<"color"> = $props()
	const hexOf = (color: Color) => color && hexColor(color)
	const isSame = $derived(rows.every(({ value }) => hexOf(value) === hexOf(rows[0].value)))
	const label = $derived(rows[0].label || "Color")
</script>

<Row
	{label}
	tooltip={rows[0].tooltip}
	isSet={rows.some(({ value }) => value !== null)}
	reset={() => {
		change((row) => row.set(null))
		finish()
	}}>
	<ColorPicker
		{label}
		color={isSame ? hexOf(rows[0].value) : null}
		text={!isSame ? "mixed"
		: rows[0].category === "fill" ? "none"
		: "default"}
		fallback={!isSame || rows[0].category === "fill" ? undefined : "var(--foreground)"}
		change={(color) => change((row) => (hexOf(row.value) === color ? {} : row.set(color)))}
		{finish} />
</Row>
