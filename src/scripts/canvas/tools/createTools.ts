import { Toolbox } from "../../editor/toolbox"
import type { Canvas } from "../canvas"
import { CarryTool } from "./carryTool"
import { EraseTool } from "./eraseTool"
import { PlaceTool } from "./placeTool"
import { listenToPointer } from "./pointerInput"
import { SelectTool } from "./selectTool"

/** The tools of a canvas. They get what the mouse and the fingers do on it. */
export function createTools(canvas: Canvas) {
	const selectTool = new SelectTool(canvas)
	const eraseTool = new EraseTool(canvas)
	const toolbox = new Toolbox(selectTool)
	const placeTool = new PlaceTool(canvas, toolbox, selectTool)
	const carryTool = new CarryTool(canvas, toolbox, selectTool)

	const { node } = canvas.svg
	listenToPointer(node, toolbox)
	node.addEventListener("contextmenu", (event) => event.preventDefault())
	toolbox.subscribe((active) => {
		node.classList.toggle("placing", active === placeTool || active === carryTool)
		canvas.setPanning(active !== eraseTool)
	})
	return { toolbox, selectTool, eraseTool, placeTool, carryTool }
}
