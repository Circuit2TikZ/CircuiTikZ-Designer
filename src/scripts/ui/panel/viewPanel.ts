import type { App } from "../../commands/app"
import { commands, runCommand } from "../../commands/commands"
import type { ViewSettings } from "../../state/viewSettings"
import { TextProperty } from "./inputs/textProperty"

const inputOf = (id: string) => document.getElementById(id) as HTMLInputElement

/** The settings of the view and the name of the design. The panel shows them if nothing is selected. */
export function initViewPanel(app: App, view: ViewSettings) {
	const designName = new TextProperty("Design Name", "")
	designName.addChangeListener(({ value }) => {
		app.toolbox.switchTo(app.selectTool)
		view.update({ designName: value })
	})
	designName.onFinish = () => app.editor.history.commit()
	document.getElementById("view-properties").firstElementChild.prepend(designName.getHTMLElement())

	const [minorSlider, majorSlider, gridVisible] = ["minorSliderInput", "majorSliderInput", "gridVisible"].map(inputOf)
	minorSlider.addEventListener("input", () => view.update({ majorGridSubdivisions: +minorSlider.value }))
	majorSlider.addEventListener("input", () => view.update({ majorGridSizecm: +majorSlider.value }))
	gridVisible.addEventListener("change", () => view.update({ gridVisible: gridVisible.checked }))

	document.getElementById("resetViewButton").addEventListener("click", () => runCommand(app, commands.resetView))
	document.getElementById("fitViewButton").addEventListener("click", () => runCommand(app, commands.fitView))

	view.subscribe((values) => {
		const { majorGridSizecm, majorGridSubdivisions } = values
		gridVisible.checked = values.gridVisible
		minorSlider.value = String(majorGridSubdivisions)
		majorSlider.value = String(majorGridSizecm)
		const minorSize = (majorGridSizecm / majorGridSubdivisions).toLocaleString(undefined, {
			maximumFractionDigits: 2,
		})
		document.getElementById("majorLabel").innerText = `${majorGridSizecm} cm`
		document.getElementById("minorLabel").innerText = String(majorGridSubdivisions)
		document.getElementById("gridInfo").innerText = `${minorSize} cm`

		designName.updateValue(values.designName, true, false)
		document.title = (values.designName ? `${values.designName} - ` : "") + "CircuiTikZ Designer"
	})
}
