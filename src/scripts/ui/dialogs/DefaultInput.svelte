<script lang="ts">
	import { toHex, toXcolor } from "../../ctikz/color"
	import { valueName } from "../../ctikz/optionSwitches"
	import type { OptionValue } from "../../save/legacyOptions"
	import type { Editor } from "../../editor/editor"
	import { previewOfDefault } from "../choicePreviews"
	import ChoicePreview from "../components/ChoicePreview.svelte"
	import * as Select from "../components/select"
	import { Switch } from "../components/switch"
	import ColorPicker from "../panel/inputs/ColorPicker.svelte"
	import NumberField from "../panel/inputs/NumberField.svelte"
	import type { DefaultField } from "./globalDefaults"

	interface Props {
		editor: Editor
		field: DefaultField
		/** Undefined for CircuiTikZ's */
		value: OptionValue | undefined
		set: (value: OptionValue | undefined) => void
		/** Ends the undo step */
		finish: () => void
	}
	/** The input for one global default */
	let { editor, field, value, set, finish }: Props = $props()

	const entries = $derived.by(() => {
		if (field.type !== "choice") return []
		const { values, circuitikz, key } = field
		const own = values.get(circuitikz) ?? (circuitikz === undefined ? "" : valueName(key, circuitikz))
		const others = [...values].filter(([value]) => value !== circuitikz)
		return [
			{ value: undefined as OptionValue | undefined, name: own ? `${own} (default)` : "Default" },
			...others.map(([value, name]) => ({ value, name })),
		]
	})
	const own = $derived(field.type === "choice" ? field.circuitikz : undefined)
	const preview = $derived(previewOfDefault(editor, field))
	/** The values can be numbers, the list only has texts */
	const chosen = $derived(
		Math.max(
			entries.findIndex((entry) => entry.value === value),
			0
		)
	)
</script>

{#if field.type === "number"}
	<NumberField
		label={field.label}
		value={typeof value === "number" ? value : field.circuitikz}
		placeholder="default"
		min={field.min}
		max={field.max}
		step={0.1}
		isDefault={value === undefined}
		change={(number) => {
			// TeX's lengths have about five decimals
			const rounded = Number(number.toFixed(4))
			set(rounded === field.circuitikz ? undefined : rounded)
		}}
		{finish} />
{:else if field.type === "color"}
	<div class="w-28">
		<ColorPicker
			label={field.label}
			color={value === undefined ? null : (toHex(String(value)) ?? "#000000")}
			text={field.circuitikz === "none" ? "none" : "default"}
			fallback={field.circuitikz === "none" ? undefined : toHex(field.circuitikz)}
			change={(color) => set(toXcolor(color))}
			{finish} />
	</div>
{:else if field.type === "switch"}
	<Switch
		aria-label={field.label}
		bind:checked={
			() => value === field.onValue,
			(checked) => {
				set(checked ? field.onValue : undefined)
				finish()
			}
		} />
{:else}
	<Select.Root
		type="single"
		value={String(chosen)}
		onValueChange={(index) => {
			set(entries[Number(index)].value)
			finish()
		}}>
		<Select.Trigger
			size="sm"
			class="bg-background w-60 rounded-md max-sm:w-36 text-[1rem]"
			aria-label={field.label}>
			{#if preview}<ChoicePreview {preview} key={entries[chosen].value ?? own} isSmall />{/if}
			<span class="flex-1 truncate text-left">{entries[chosen].name}</span>
		</Select.Trigger>
		<Select.Content>
			{#each entries as { name, value = own }, i (i)}<Select.Item
					class="text-[1rem]"
					value={String(i)}
					label={name}>
					{#if preview}<ChoicePreview {preview} key={value} />{/if}{name}
				</Select.Item>{/each}
		</Select.Content>
	</Select.Root>
{/if}
