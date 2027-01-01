<script lang="ts">
	import type { App } from "../../commands/app"
	import { commands, runCommand } from "../../commands/commands"
	import type { ViewSettings } from "../../state/viewSettings"
	import Field from "./inputs/Field.svelte"

	/** The name of the design, and the settings of the view */
	let { app, view }: { app: App; view: ViewSettings } = $props()

	const gridSpacing = $derived(
		($view.majorGridSizecm / $view.majorGridSubdivisions).toLocaleString(undefined, { maximumFractionDigits: 2 })
	)
	$effect(() => {
		document.title = ($view.designName ? `${$view.designName} - ` : "") + "CircuiTikZ Designer"
	})
</script>

<div class="d-flex flex-column w-100 h-auto gap-3">
	<Field>
		<span class="input-group-text">Design Name</span>
		<input
			class="form-control"
			type="text"
			value={$view.designName}
			oninput={({ currentTarget }) => {
				app.toolbox.switchTo(app.selectTool)
				view.update({ designName: currentTarget.value })
			}} />
	</Field>
	<div class="m-0 p-0 d-flex justify-content-between align-items-center">
		<button
			type="button"
			class="btn btn-primary flex-grow-1 fs-5"
			id="resetViewButton"
			onclick={() => runCommand(app, commands.resetView)}>
			Reset view
		</button>
	</div>
	<div class="m-0 p-0 d-flex justify-content-between align-items-center">
		<button
			type="button"
			class="btn btn-primary flex-grow-1 fs-5"
			id="fitViewButton"
			onclick={() => runCommand(app, commands.fitView)}>
			Fit view
		</button>
	</div>
	<div class="form-check form-switch m-0 p-0 d-flex justify-content-between align-items-center">
		<span class="form-check-label">Enable grid</span>
		<input
			class="form-check-input m-0 fs-4"
			type="checkbox"
			role="switch"
			id="gridVisible"
			checked={$view.gridVisible}
			onchange={({ currentTarget }) => view.update({ gridVisible: currentTarget.checked })} />
	</div>
	<div>
		<div class="d-flex w-100 justify-content-between align-items-baseline">
			<label for="majorSliderInput" class="form-label">Grid cell size</label>
			<span id="majorLabel">{$view.majorGridSizecm} cm</span>
		</div>
		<input
			type="range"
			class="form-range"
			min="1"
			max="5"
			id="majorSliderInput"
			value={$view.majorGridSizecm}
			oninput={({ currentTarget }) => view.update({ majorGridSizecm: currentTarget.valueAsNumber })} />
	</div>
	<div>
		<div class="d-flex w-100 justify-content-between align-items-baseline">
			<label for="minorSliderInput" class="form-label">Grid cell subdivisions</label>
			<span id="minorLabel">{$view.majorGridSubdivisions}</span>
		</div>
		<input
			type="range"
			class="form-range"
			min="1"
			max="10"
			step="1"
			id="minorSliderInput"
			value={$view.majorGridSubdivisions}
			oninput={({ currentTarget }) => view.update({ majorGridSubdivisions: currentTarget.valueAsNumber })} />
	</div>
	<div
		class="w-100 border border-info-subtle bg-info-subtle text-info-emphasis rounded p-2 d-flex justify-content-between align-items-center gap-2">
		<div class="flex-shrink-1">Current grid spacing:</div>
		<span id="gridInfo" class="flex-shrink-0">{gridSpacing} cm</span>
	</div>
</div>
