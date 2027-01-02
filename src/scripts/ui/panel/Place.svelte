<script lang="ts">
	import type { App } from "../../commands/app"
	import { moveTo, rotate, rotateInPlace } from "../../commands/arrange"
	import type { Component } from "../../model/component"
	import type { PathSymbol } from "../../model/kinds/pathSymbol"
	import { isSamePoint, type Vector } from "../../model/values"
	import IconRow from "./inputs/IconRow.svelte"
	import NumberField from "./inputs/NumberField.svelte"
	import Row from "./inputs/Row.svelte"
	import Slide from "./inputs/Slide.svelte"
	import type { PanelState } from "./panelState.svelte"
	import Rows from "./Rows.svelte"

	/** Where a component is, how it is turned and how large it is */
	let { app, panel }: { app: App; panel: PanelState } = $props()
	const { editor } = $derived(app)
	const ids = $derived(panel.selected.map(({ id }) => id))

	const CM = 96 / 2.54
	const only = $derived(panel.single)
	const position = $derived(only && "position" in only ? (only.position as Vector) : undefined)
	const ends = $derived(only?.kind === "path" ? only.points : undefined)
	/** Only nodes and shapes save an angle */
	const rotation = $derived(only && "rotation" in only ? (only.rotation as number) : undefined)

	function moveEnds(points: readonly [Vector, Vector]) {
		// without a length, it would have no direction
		if (!isSamePoint(...points)) editor.document.update<PathSymbol>(only.id, { points })
	}
	const rotateTo = (degrees: number) => rotateInPlace(editor, [only.id], degrees - rotation)
	const finish = () => editor.history.commit()

	/** The parts of a wire are horizontal and vertical */
	const hasWire = (component: Component): boolean =>
		component.kind === "wire" || (component.members?.some(hasWire) ?? false)
	const turnsOnlyBy90 = $derived(panel.selected.some(hasWire))

	const turns = $derived(
		[90, 45, -45, -90].map((degrees) => ({
			label: `Rotate ${Math.abs(degrees)}° ${degrees > 0 ? "counterclockwise" : "clockwise"}`,
			icon: degrees > 0 ? "rotate_left" : "rotate_right",
			text: `${Math.abs(degrees)}°`,
			disabled: turnsOnlyBy90 && Math.abs(degrees) === 45,
			// several ones around their common middle
			run: () => editor.step(() => (ids.length === 1 ? rotateInPlace : rotate)(editor, ids, degrees)),
		}))
	)
</script>

<!-- In cm with y upwards, like in TikZ -->
{#snippet point(label: string, { x, y }: Vector, moveTo: (to: Vector) => void)}
	<Row label="{label} (cm)" isWide isStacked>
		{#each [{ axis: "x", value: x / CM, to: (x: number) => ({ x: x * CM, y }) }, { axis: "y", value: -y / CM || 0, to: (y: number) => ({ x, y: -y * CM }) }] as { axis, value, to } (axis)}
			<span class="text-muted-foreground text-xs">{axis}</span>
			<NumberField
				label="{label} {axis}"
				{value}
				min={-500}
				max={500}
				step={0.25}
				grows
				change={(value) => moveTo(to(value))}
				{finish} />
		{/each}
	</Row>
{/snippet}

{#if position}
	{@render point("Position", position, (to) => moveTo(editor, only.id, to))}
{:else if ends}
	{@render point("Start", ends[0], (to) => moveEnds([to, ends[1]]))}
	{@render point("End", ends[1], (to) => moveEnds([ends[0], to]))}
{/if}
{#if rotation !== undefined}
	<Row
		label="Rotation"
		isSet={rotation !== 0}
		reset={() => {
			rotateTo(0)
			finish()
		}}>
		<Slide
			label="Rotation"
			value={rotation}
			slider={{ min: -180, max: 180, step: 15 }}
			change={rotateTo}
			{finish} />
		<NumberField
			label="Rotation"
			value={rotation}
			min={-360}
			max={360}
			step={15}
			unit="°"
			change={rotateTo}
			{finish} />
	</Row>
{/if}
<IconRow label="Turn by" buttons={turns} />
<Rows {panel} rows={panel.rows.filter(({ category }) => category === "place")} />
