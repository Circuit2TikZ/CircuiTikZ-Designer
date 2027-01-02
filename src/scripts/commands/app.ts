import type { Editor } from "../editor/editor.ts"
import type { Tool, Toolbox } from "../editor/toolbox.ts"
import type { SvgPart } from "../export/svg.ts"
import type { Component, ComponentId } from "../model/component.ts"
import type { AnyComponent } from "../model/kinds/components.ts"
import type { Clipboard } from "./clipboard.ts"

/** What the commands need from the page */
export interface Page {
	openLibrary(): void
	/** For the list of what was used last. @param entry its key in the library */
	showUsed(entry: string): void
	openImport(tab: "upload" | "paste"): void
	showSaveFile(json: string): void
	showTikz(code: string): void
	showSvg(parts: readonly SvgPart[]): void
	warn(message: string): void
}

/** Which part of the canvas is visible */
export interface CanvasPosition {
	readonly viewBox: { x: number; y: number; width: number; height: number }
	readonly viewZoom: number
}

/** What the page needs from the canvas */
export interface CanvasAccess {
	position: CanvasPosition
	/** All components, for the exported SVG */
	readonly parts: readonly SvgPart[]
	/** Shows all components, or the origin if there are none */
	fitView(): void
	resetView(): void
	/** Marks a pin of the selected components, by the name of its anchor. Null for none. */
	showPin(pin: string | null): void
}

export interface SelectingTool extends Tool {
	/** Marks a component as if the mouse was on it, also a single member of a group. Null for none. */
	hoverComponent(id: ComponentId | null): void
}

export interface PlacingTool extends Tool {
	/** What is being placed */
	readonly component: Component | null
	/**
	 * Places new components with the mouse, one after the other
	 *
	 * @param create creates the next one
	 * @param onlyStraight for a wire: whether all its segments are straight
	 */
	place(create: () => AnyComponent, onlyStraight?: boolean): void
}

export interface CarryingTool extends Tool {
	/**
	 * New components hang on the mouse until a click places them, or are placed in the middle of the view if there is no
	 * mouse. Together one undo step.
	 *
	 * @param add adds them to the document, without an undo step of its own
	 */
	carry(add: () => readonly ComponentId[]): void
}

/** Everything that a command can work with. The page creates it, a test its own. */
export interface App {
	readonly editor: Editor
	readonly toolbox: Toolbox
	readonly selectTool: SelectingTool
	readonly eraseTool: Tool
	readonly placeTool: PlacingTool
	readonly carryTool: CarryingTool
	readonly clipboard: Clipboard
	readonly canvas: CanvasAccess
	readonly page: Page
}
