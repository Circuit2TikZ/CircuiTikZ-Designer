import { align, distribute, flip, rotate, type Side } from "../../commands/arrange"
import { group } from "../../commands/group"
import { bringToFront, moveOneStep, sendToBack } from "../../commands/order"
import type { Editor } from "../../editor/editor"
import { ButtonGridProperty } from "./inputs/buttonGridProperty"
import { SectionHeaderProperty } from "./inputs/sectionHeaderProperty"

/** The buttons for several selected components. Each click is one undo step. */
export function createSelectionButtons(editor: Editor): HTMLElement[] {
	const changeOrder = (command: typeof bringToFront) =>
		editor.step(() => command(editor.document, editor.selection.ids))
	const rotateSelection = (degrees: number) => editor.step(() => rotate(editor, editor.selection.ids, degrees))
	const flipSelection = (horizontal: boolean) => editor.step(() => flip(editor, editor.selection.ids, horizontal))
	const alignSelection = (side: Side, axis: "x" | "y") =>
		editor.step(() => align(editor, editor.selection.ids, side, axis))
	const distributeSelection = (what: "middles" | "spaces", axis: "x" | "y") =>
		editor.step(() => distribute(editor, editor.selection.ids, what, axis))

	const rows: HTMLElement[] = []
	const positioning = new ButtonGridProperty(
		2,
		[
			["Rotate 90° CW", "rotate_right"],
			["Rotate 90° CCW", "rotate_left"],
			["Rotate 45° CW", "rotate_right"],
			["Rotate 45° CCW", "rotate_left"],
			["Flip vertically", ["flip", "rotateText"]],
			["Flip horizontally", "flip"],
		],
		[
			() => rotateSelection(-90),
			() => rotateSelection(90),
			() => rotateSelection(-45),
			() => rotateSelection(45),
			() => flipSelection(true),
			() => flipSelection(false),
		],
		false,
		[
			"Rotate the components 90 degrees clockwise",
			"Rotate the components 90 degrees counter clockwise",
			"Rotate the components 45 degrees clockwise",
			"Rotate the components 45 degrees counter clockwise",
			"Flip the components around its x-axis",
			"Flip the components around its y-axis",
		]
	)
	rows.push(positioning.buildHTML())

	rows.push(new SectionHeaderProperty("Ordering").buildHTML())
	const ordering = new ButtonGridProperty(
		2,
		[
			["Foreground", ""],
			["Background", ""],
			["Forward", ""],
			["Backward", ""],
		],
		[
			() => changeOrder(bringToFront),
			() => changeOrder(sendToBack),
			() => changeOrder((document, ids) => moveOneStep(document, ids, 1)),
			() => changeOrder((document, ids) => moveOneStep(document, ids, -1)),
		],
		false,
		[
			"Bring the components to the foreground",
			"Move the components to the background",
			"Move the components one step towards the foreground",
			"Move the components one step towards the background",
		]
	)
	rows.push(ordering.buildHTML())

	rows.push(new SectionHeaderProperty("Grouping").buildHTML())
	const grouping = new ButtonGridProperty(
		1,
		[["Group", ""]],
		[() => editor.step(() => group(editor, editor.selection.ids))]
	)
	rows.push(grouping.buildHTML())

	rows.push(new SectionHeaderProperty("Align").buildHTML())
	const alignment = new ButtonGridProperty(
		3,
		[
			["", "align_horizontal_left"],
			["", "align_horizontal_center"],
			["", "align_horizontal_right"],
			["", "align_vertical_top"],
			["", "align_vertical_center"],
			["", "align_vertical_bottom"],
		],
		[
			() => alignSelection("start", "x"),
			() => alignSelection("middle", "x"),
			() => alignSelection("end", "x"),
			() => alignSelection("start", "y"),
			() => alignSelection("middle", "y"),
			() => alignSelection("end", "y"),
		]
	)
	rows.push(alignment.buildHTML())

	rows.push(new SectionHeaderProperty("Distribute").buildHTML())
	const distribution = new ButtonGridProperty(
		2,
		[
			["Center", "horizontal_distribute"],
			["Spacing", "align_justify_space_even"],
			["Center", "vertical_distribute"],
			["Spacing", "align_space_even"],
		],
		[
			() => distributeSelection("middles", "x"),
			() => distributeSelection("spaces", "x"),
			() => distributeSelection("middles", "y"),
			() => distributeSelection("spaces", "y"),
		]
	)
	rows.push(distribution.buildHTML())

	return rows
}
