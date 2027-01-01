import { Toolbox } from "../editor/toolbox"
import { EraseTool } from "./eraseTool"
import { PlaceTool } from "./placeTool"
import { SelectTool } from "./selectTool"

export const selectTool = new SelectTool()
export const eraseTool = new EraseTool()
export const placeTool: PlaceTool = new PlaceTool(() => tools, selectTool)
export const tools = new Toolbox(selectTool)
