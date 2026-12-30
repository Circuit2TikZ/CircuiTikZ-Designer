import { App, expect } from "./app"

/** How many elements are drawn on the canvas. The cursor is only added when it is needed first. */
const countDrawn = (app: App) =>
	app.page.locator("#canvas").evaluate((canvas) => canvas.querySelectorAll(":scope > :not(#snapCursorUse)").length)

const viewBox = (app: App) => app.page.locator("#canvas").getAttribute("viewBox")

/** How many elements an empty canvas has. Call it before anything is drawn. */
export const emptyCanvas = countDrawn

/**
 * Checks that the app isn't stuck, whatever happened before: does what a user would do to get out of it (release the
 * mouse, close dialogs, press Escape), and then uses all the basic features once.
 *
 * @param empty the result of {@link emptyCanvas}
 */
export async function expectUsable(app: App, empty: number) {
	const { page } = app
	// goes on after a failure, to report everything that is broken
	const check = expect.configure({ soft: true, timeout: 2000 })
	for (const button of ["left", "right", "middle"] as const) await page.mouse.up({ button })
	for (const key of ["Shift", "Control", "Alt", "ArrowRight"]) await page.keyboard.up(key)
	for (const dialog of ["#exportModal", "#loadModal", "#importReportModal", "#leftOffcanvas"]) {
		const close = page.locator(`${dialog}.show .btn-close`)
		if (await close.isVisible()) await close.click()
		await check(page.locator(dialog), `${dialog} can be closed`).toBeHidden()
	}
	await page.evaluate(() => (document.activeElement as HTMLElement)?.blur?.())
	await app.press("Escape")
	await check(page.locator("#modeDragPan"), "the move tool is active").toHaveClass(/selected/)

	// nothing is still attached to the mouse
	const before = await app.save()
	const view = await viewBox(app)
	await app.move(1, 1)
	await app.move(3, 2, 3)
	check(await viewBox(app), "the view doesn't follow the mouse").toBe(view)
	check(await app.save(), "nothing follows the mouse").toBe(before)
	check(before, "no broken numbers are saved").not.toMatch(/null|NaN/)
	await check(page.locator("#canvas .dragging"), "nothing is still dragged").toHaveCount(0)
	await check(page.locator('#canvas > circle[stroke="var(--bs-yellow)"]'), "no snapping marks are left").toHaveCount(
		0
	)

	// back to an area that is certainly visible. The button is hidden while something is selected.
	await app.resetView()

	// every change is in the undo history: otherwise undo skips a step and redo doesn't come back to this
	await app.press("Control+z")
	if ((await app.save()) != before) {
		await app.press("Control+y")
		check(await app.save(), "undo and redo come back to the same state").toBe(before)
	}

	// the undo history is intact: all the way back and forth again
	for (let i = 0; i < 8; i++) await app.press("Control+z")
	for (let i = 0; i < 8; i++) await app.press("Control+y")
	const latest = await app.save()

	// a component can be placed, selected, dragged, and all of that undone
	const count = JSON.parse(latest).components.length
	await app.place("c", [1, 1], [3, 1])
	let components = await app.components()
	check(components, "a capacitor is placed").toHaveLength(count + 1)
	check(components.at(-1), "a capacitor is placed").toMatchObject({ id: "capacitor" })
	const placed = components.at(-1).points
	await app.drag([2, 1], [2, 2])
	components = await app.components()
	check(components.at(-1).points[0].y, "it can be dragged").toBeLessThan(placed[0].y - 10)
	await app.press("Control+z")
	check((await app.components()).at(-1).points, "the drag is undone").toEqual(placed)
	await app.press("Control+z")
	check(await app.save(), "placing is undone").toBe(latest)

	// everything can be deleted, and nothing stays on the canvas
	await app.press("Control+a")
	await app.press("Delete")
	check(await app.components(), "everything is deleted").toEqual([])
	await app.press("Escape")
	check(await countDrawn(app), "nothing is left on the empty canvas").toBe(empty)

	// what was saved can be loaded, and is still there after a reload
	if (count > 0) {
		await app.importText(latest)
		await check(page.locator("#importReportModal")).toBeHidden()
		check(await app.save(), "the saved file can be loaded").toBe(latest)
		await app.open()
		await check.poll(() => app.save(), { message: "it is there after a reload" }).toBe(latest)
	}
}
