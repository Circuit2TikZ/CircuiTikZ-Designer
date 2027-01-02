<script lang="ts">
	import { Switch } from "../../components/switch"
	import { effective, type InputProps } from "./input"
	import Row from "./Row.svelte"

	let { rows, change, finish }: InputProps<"defaultSwitch"> = $props()
	const isOn = $derived(rows.every(effective))
	const isMixed = $derived(!isOn && rows.some(effective))
	const isSet = $derived(rows.some(({ value }) => value !== null))
</script>

<Row
	label={rows[0].label}
	tooltip={rows[0].tooltip}
	{isSet}
	reset={() => {
		change((row) => row.set(null))
		finish()
	}}>
	<Switch
		aria-label={rows[0].label}
		bind:checked={
			() => isOn,
			(checked) => {
				change((row) => row.set(checked))
				finish()
			}
		} />
	<span class="text-muted-foreground text-xs">
		{isMixed ? "mixed"
		: isSet ? ""
		: "default"}
	</span>
</Row>
