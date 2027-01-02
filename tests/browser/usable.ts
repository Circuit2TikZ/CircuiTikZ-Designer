import { App, expect as baseExpect, type SavedComponent } from "./app"

// shorter than the default: everything is already there when it is checked
const expect = baseExpect.configure({ timeout: 2000 })

/** How many elements are drawn on the canvas. The cursor is only added when it is needed first. */
export const countDrawn = (app: App) =>
	app.page
		.locator("#canvas")
		.evaluate((canvas) => canvas.querySelectorAll(":scope > *, :scope > g > :not(#snapCursorUse)").length)

/** Whether a saved component has no place yet, e.g. a wire before its first click */
const notPlaced = ({ type, points, position }: SavedComponent) =>
	type != "group" && (points ? points.length < 2 : !position)

const viewBox = (app: App) => app.page.locator("#canvas").getAttribute("viewBox")

/**
 * Checks that nothing is stuck after an interrupted action: does what a user would do to get out of it (release the
 * mouse, close dialogs, press Escape), and looks for anything that was left behind. The canvas is empty afterwards.
 *
 * @param empty what {@link countDrawn} returned before anything was drawn
 */
export async function expectNothingStuck(app: App, empty: number) {
	const { page } = app
	// not the middle one: on Linux it pastes the last selected text, into the search if the library is open
	for (const button of ["left", "right"] as const) await page.mouse.up({ button })
	for (const key of ["Shift", "Control", "Alt", "ArrowRight"]) await page.keyboard.up(key)
	for (const dialog of ["#exportModal", "#loadModal", "#importReportModal"]) {
		const close = page.locator(`${dialog} [aria-label=Close]`)
		if (await close.isVisible()) await close.click()
		await expect(page.locator(dialog), `${dialog} can be closed`).toBeHidden()
	}
	const closeLibrary = app.library.getByRole("button", { name: "Close the library" })
	if (await closeLibrary.isVisible()) await closeLibrary.click()
	await page.evaluate(() => (document.activeElement as HTMLElement)?.blur?.())
	await app.press("Escape")
	await expect(page.locator("#modeDragPan"), "the move tool is active").toHaveAttribute("aria-pressed", "true")

	// nothing is still attached to the mouse
	const before = await app.state()
	const view = await viewBox(app)
	await app.move(1, 1)
	await app.move(3, 2, 3)
	expect(await viewBox(app), "the view doesn't follow the mouse").toBe(view)
	expect(await app.state(), "nothing follows the mouse").toBe(before)
	await expect(page.locator("#selectionRectangle"), "no selection box is open").toHaveAttribute("width", "0")
	expect(before, "no broken numbers are saved").not.toMatch(/null|NaN/)
	await expect(page.locator("#canvas .dragging"), "nothing is still dragged").toHaveCount(0)
	await expect(page.locator('#marks > circle[stroke="var(--canvas-snapping)"]'), "no snapping marks").toHaveCount(0)

	// every change is in the undo history: otherwise undo skips a step and redo doesn't come back to this
	await app.press("Control+z")
	const undone = await app.state()
	expect(JSON.parse(undone).components.filter(notPlaced), "undo brings back nothing that isn't placed").toEqual([])
	if (undone != before) {
		await app.press("Control+y")
		expect(await app.state(), "undo and redo come back to the same state").toBe(before)
	}

	// everything can be deleted, and nothing stays on the canvas
	await app.clear()
	expect(await app.components(), "everything is deleted").toEqual([])
	expect(await countDrawn(app), "nothing is left on the empty canvas").toBe(empty)
}

/** Checks that the basic features still work, and that the undo history and the browser tab are intact */
export async function expectUsable(app: App) {
	await app.resetView()
	for (let i = 0; i < 8; i++) await app.press("Control+z")
	for (let i = 0; i < 8; i++) await app.press("Control+y")
	const before = await app.save()
	const count = JSON.parse(before).components.length

	await app.place("c", [1, 1], [3, 1])
	let components = await app.components()
	expect(components, "a capacitor is placed").toHaveLength(count + 1)
	expect(components.at(-1), "a capacitor is placed").toMatchObject({ id: "capacitor" })
	const placed = components.at(-1).points
	await app.drag([2, 1], [2, 2])
	components = await app.components()
	expect(components.at(-1).points[0].y, "it can be dragged").toBeLessThan(placed[0].y - 10)

	await app.open()
	await expect.poll(() => app.components(), { message: "it is there after a reload" }).toEqual(components)
}
