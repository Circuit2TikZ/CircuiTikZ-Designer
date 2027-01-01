import { align, distribute, flip, flipInPlace, rotate, rotateInPlace } from "../../commands/arrange"
import { group, ungroup } from "../../commands/group"
import { bringToFront, moveOneStep, sendToBack } from "../../commands/order"
import type { Editor } from "../../editor/editor"
import type { AnyComponent } from "../../model/kinds/components"

export interface PanelButton {
	label?: string
	icon?: string
	/** Whether the icon is shown turned by 90° */
	isIconTurned?: boolean
	tooltip?: string
	run: () => void
}

/** Some buttons side by side, with a heading above them */
export interface ButtonSection {
	title?: string
	columns: 1 | 2 | 3
	buttons: PanelButton[]
}

/** The ones at the top, and the ones after the rows for the placement, e.g. the scale */
export interface Buttons {
	top: ButtonSection[]
	ordering: ButtonSection[]
}

/** The buttons for the selected components. Each click is one undo step. */
export function buttonsFor(editor: Editor, selected: readonly AnyComponent[]): Buttons {
	if (selected.length === 0) return { top: [], ordering: [] }
	const { document } = editor
	const ids = selected.map(({ id }) => id)
	const isSingle = ids.length === 1
	const what = isSingle ? "component" : "components"
	const step = (action: () => void) => () => editor.step(action)
	const turn = (degrees: number) => step(() => (isSingle ? rotateInPlace : rotate)(editor, ids, degrees))
	const mirror = (horizontal: boolean) => step(() => (isSingle ? flipInPlace : flip)(editor, ids, horizontal))

	const placing: ButtonSection = {
		columns: 2,
		buttons: [
			["Rotate 90° CW", "rotate_right", "90 degrees clockwise", -90] as const,
			["Rotate 90° CCW", "rotate_left", "90 degrees counter clockwise", 90] as const,
			["Rotate 45° CW", "rotate_right", "45 degrees clockwise", -45] as const,
			["Rotate 45° CCW", "rotate_left", "45 degrees counter clockwise", 45] as const,
		].map(([label, icon, how, degrees]): PanelButton => ({
			label,
			icon,
			tooltip: `Rotate the ${what} ${how}`,
			run: turn(degrees),
		})),
	}
	placing.buttons.push(
		{
			label: "Flip vertically",
			icon: "flip",
			isIconTurned: true,
			tooltip: `Flip the ${what} around its x-axis`,
			run: mirror(true),
		},
		{ label: "Flip horizontally", icon: "flip", tooltip: `Flip the ${what} around its y-axis`, run: mirror(false) }
	)

	const ordering: ButtonSection = {
		title: "Ordering",
		columns: 2,
		buttons: [
			{
				label: "Foreground",
				tooltip: `Bring the ${what} to the foreground`,
				run: step(() => bringToFront(document, ids)),
			},
			{
				label: "Background",
				tooltip: `Move the ${what} to the background`,
				run: step(() => sendToBack(document, ids)),
			},
			{
				label: "Forward",
				tooltip: `Move the ${what} one step towards the foreground`,
				run: step(() => moveOneStep(document, ids, 1)),
			},
			{
				label: "Backward",
				tooltip: `Move the ${what} one step towards the background`,
				run: step(() => moveOneStep(document, ids, -1)),
			},
		],
	}
	const ungrouping: ButtonSection = {
		title: isSingle ? "Grouping" : undefined,
		columns: 1,
		buttons: [{ label: "Ungroup", run: step(() => ungroup(editor, ids[0])) }],
	}
	const forGroups = selected.every(({ kind }) => kind === "group") ? [ungrouping] : []
	if (isSingle) {
		return { top: [placing], ordering: [ordering, ...forGroups] }
	}

	const aligning = (["x", "y"] as const).flatMap((axis) =>
		(["start", "middle", "end"] as const).map((side) => ({
			icon: `align_${ICONS[axis][side]}`,
			run: step(() => align(editor, ids, side, axis)),
		}))
	)
	const distributing = (label: string, icon: string, spacing: "middles" | "spaces", axis: "x" | "y") => ({
		label,
		icon,
		run: step(() => distribute(editor, ids, spacing, axis)),
	})
	const top: ButtonSection[] = [
		placing,
		ordering,
		{
			title: "Grouping",
			columns: 1,
			buttons: [{ label: "Group", run: step(() => group(editor, ids)) }],
		},
		{ title: "Align", columns: 3, buttons: aligning },
		{
			title: "Distribute",
			columns: 2,
			buttons: [
				distributing("Center", "horizontal_distribute", "middles", "x"),
				distributing("Spacing", "align_justify_space_even", "spaces", "x"),
				distributing("Center", "vertical_distribute", "middles", "y"),
				distributing("Spacing", "align_space_even", "spaces", "y"),
			],
		},
	]
	return { top, ordering: forGroups }
}

const ICONS = {
	x: { start: "horizontal_left", middle: "horizontal_center", end: "horizontal_right" },
	y: { start: "vertical_top", middle: "vertical_center", end: "vertical_bottom" },
}
