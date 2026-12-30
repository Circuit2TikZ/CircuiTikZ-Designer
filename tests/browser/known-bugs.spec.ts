import { expect, saveFile, test } from "./app"

// Bugs that aren't fixed yet, one test for each cause. They describe how it should be and are expected to fail. When a
// bug is fixed, its test "passes unexpectedly": move it to the other tests, and remove its cases in interrupt.spec.ts.
test.beforeEach(() => test.fail())

test("the first step in a new tab can be undone", async ({ app }) => {
	// a new tab doesn't record its empty canvas as the first undo state
	await app.place("r", [2, 5], [4, 5])
	await app.press("Control+z")
	expect(await app.components()).toEqual([])
})

test("a click on the empty canvas selects nothing, also with a component at the origin", async ({ app }) => {
	// Chromium's box of the empty selection rectangle is at (0, 0)
	await app.importText("\\node[circ] at (0, 0) {}; \\node[circ] at (4, 4) {};")
	await app.click(2, 2)
	await expect(app.panelTitle).toHaveText("General settings", { timeout: 500 })
})

test("nothing is selected after an SVG export", async ({ app }) => {
	// The components look deselected, but are still in the list of selected ones: Delete removes them. Rotate, flip, copy
	// and align throw an error. The same after a component was placed or erased.
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	await app.exportSvg()
	await expect(app.page.locator(".selectionElement:visible")).toHaveCount(0)
	await app.press("Delete")
	expect(await app.components()).toHaveLength(2)
})

test("a component that was cut doesn't come back as a ghost", async ({ app, page }) => {
	// Cut keeps the removed components selected. "Foreground" in the panel draws them again, but they aren't part of the
	// circuit: they can't be selected or deleted, and aren't saved.
	for (const y of [1, 3, 5]) await app.place("c", [2, y], [4, y])
	await app.click(3, 5)
	await app.press("Control+x")
	const button = app.button("Foreground")
	if (await button.isVisible()) await button.click()
	const drawn = await page.locator("#canvas > g:has(path)").count()
	expect(drawn).toBe((await app.components()).length)
})

test("several components are brought to the foreground", async ({ app }) => {
	// `componentsToForeground` uses the old indices after the first component was moved: the order is wrong, and with
	// three or more selected components one can disappear from the canvas.
	const cm = 96 / 2.54
	const ids = ["circ", "ocirc", "diamondpole", "odiamondpole"]
	await app.importText(
		saveFile(...ids.map((id, index) => ({ type: "node", id, position: { x: (2 + 2 * index) * cm, y: -2 * cm } })))
	)
	await app.resetView()
	await app.click(9, 6)
	await app.drag([1, 3], [5, 1])
	await app.button("Foreground").click()
	expect((await app.components()).map(({ id }) => id)).toEqual(["diamondpole", "odiamondpole", "circ", "ocirc"])
})

test("undo only removes the last component while the mouse is held on one", async ({ app, page }) => {
	// Removing the held component throws an error, so the others aren't removed, or not loaded again
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	await app.place("l", [2, 1], [4, 1])
	await app.move(3, 3)
	await page.mouse.down()
	await app.press("Control+z")
	await page.mouse.up()
	expect((await app.components()).map(({ id }) => id)).toEqual(["american resistor", "capacitor"])
})

test("erased components come back with undo if Escape was pressed while erasing", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	const before = await app.save()
	await page.locator("#modeEraser").click()
	await app.move(3, 2)
	await page.mouse.down()
	await app.move(3, 3.5, 5)
	await app.press("Escape")
	await page.mouse.up()
	expect(await app.components()).toHaveLength(1)
	await app.press("Control+z")
	expect(await app.save()).toBe(before)
})

test("a component that isn't placed yet doesn't disturb the export", async ({ app, page }) => {
	await app.place("c", [2, 3], [4, 3])
	await app.press("r")
	await app.move(3, 2)
	await app.press("Control+e")
	await expect(page.locator("#exportedContent")).toHaveValue(/capacitor/, { timeout: 500 })
})

test("a component that isn't placed yet isn't saved with the browser tab", async ({ app, page }) => {
	await app.place("c", [2, 3], [4, 3])
	await app.press("r")
	await app.click(2, 5)
	await app.move(3, 2)
	await app.open()
	await expect(page.locator("#canvas > g.draggable").first()).toBeVisible()
	expect((await app.components()).map(({ id }) => id)).toEqual(["capacitor"])
})

test("a label with € is shown", async ({ app, page }) => {
	// MathJax 3 throws an error
	await app.place("r", [2, 5], [4, 5])
	await app.fill(app.label, "5 €")
	await expect(page.locator("#canvas > g.draggable :is(use, text)").first()).toBeAttached({ timeout: 500 })
})

test("a selection box ends when the mouse is released outside of the canvas", async ({ app, page }) => {
	// e.g. over the panel or a dialog: the canvas doesn't get the event, and the box follows the mouse
	await app.move(3, 3)
	await page.mouse.down()
	await app.move(5, 5, 3)
	await page.locator("#propertiesTitle").hover({ force: true })
	await page.mouse.up()
	await app.move(4, 4, 2)
	await expect(page.locator("#selectionRectangle")).toHaveAttribute("width", "0", { timeout: 500 })
})

test("the arrow keys move the canvas after a click on a button and on the canvas", async ({ app, page }) => {
	// The button keeps the focus. A click on the canvas only takes it from text fields (`CanvasController`).
	await page.locator("#resetViewButton").click()
	await app.click(5, 5)
	const viewBox = () => page.locator("#canvas").getAttribute("viewBox")
	const before = await viewBox()
	await app.press("ArrowLeft")
	expect(await viewBox()).not.toBe(before)
})
