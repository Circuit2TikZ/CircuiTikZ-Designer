<script lang="ts">
	import type { App } from "../../commands/app"
	import { DEFAULT_VIEW, type ViewSettings } from "../../state/viewSettings"
	import { Switch } from "../components/switch"
	import { fieldClass } from "./inputs/input"
	import Row from "./inputs/Row.svelte"
	import Slide from "./inputs/Slide.svelte"

	/** The name of the design, and the settings of the view. They are saved at once and have no undo steps. */
	let { app, view }: { app: App; view: ViewSettings } = $props()
	const spacing = $derived(Number(($view.majorGridSizecm / $view.majorGridSubdivisions).toFixed(2)))
	const resetOf = (name: "majorGridSizecm" | "majorGridSubdivisions") => ({
		isSet: $view[name] !== DEFAULT_VIEW[name],
		reset: () => view.update({ [name]: DEFAULT_VIEW[name] }),
	})
</script>

<Row label="Design name">
	<input
		class={fieldClass}
		type="text"
		aria-label="Design name"
		value={$view.designName}
		oninput={({ currentTarget }) => {
			app.toolbox.switchTo(app.selectTool)
			view.update({ designName: currentTarget.value })
		}} />
</Row>
<section aria-label="Grid">
	<h3 class="pt-4 pb-1 font-semibold">Grid</h3>
	<Row label="Visible">
		<Switch
			aria-label="Grid"
			bind:checked={() => $view.gridVisible, (gridVisible) => view.update({ gridVisible })} />
	</Row>
	<Row label="Cell size" {...resetOf("majorGridSizecm")}>
		<Slide
			label="Cell size"
			value={$view.majorGridSizecm}
			slider={{ min: 1, max: 5, step: 1 }}
			change={(majorGridSizecm) => view.update({ majorGridSizecm })} />
		<span class="w-20 text-right">{$view.majorGridSizecm} cm</span>
	</Row>
	<Row
		label="Subdivisions"
		{...resetOf("majorGridSubdivisions")}
		tooltip="Into how many parts each cell is divided. Components snap to them.">
		<Slide
			label="Subdivisions"
			value={$view.majorGridSubdivisions}
			slider={{ min: 1, max: 10, step: 1 }}
			change={(majorGridSubdivisions) => view.update({ majorGridSubdivisions })} />
		<span class="w-20 text-right whitespace-nowrap">{$view.majorGridSubdivisions} × {spacing} cm</span>
	</Row>
</section>
