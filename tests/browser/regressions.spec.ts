import { expect, test } from "./app"

// Bugs that were found by trying to break the app, one test for each cause

test("the first step in a new tab can be undone", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.press("Control+z")
	expect(await app.components()).toEqual([])
})

test("a click on the empty canvas selects nothing, also with a component at the origin", async ({ app }) => {
	// Chromium's `bbox()` of the empty selection rectangle is at (0, 0)
	await app.importText("\\node[circ] at (0, 0) {}; \\node[circ] at (4, 4) {};")
	await app.click(2, 2)
	await expect(app.panelTitle).toHaveText("Nothing selected")
})

test("a component that isn't placed yet doesn't disturb the export", async ({ app, page }) => {
	await app.place("c", [2, 3], [4, 3])
	await app.press("r")
	await app.move(3, 2)
	await app.press("Control+e")
	await expect(page.locator("#exportedContent")).toHaveValue(/capacitor/)
})

test("a label with € is shown", async ({ app, page }) => {
	// MathJax 3 throws an error for characters that are missing in its table
	await app.place("r", [2, 5], [4, 5])
	await app.setLabel("5 €")
	await expect(page.locator("#canvas > g.draggable :is(use, text)").first()).toBeAttached({ timeout: 500 })
})

test("a selection box ends when the mouse is released outside of the canvas", async ({ app, page }) => {
	// e.g. over the panel or a dialog: the canvas doesn't get the event
	await app.move(3, 3)
	await page.mouse.down()
	await app.move(5, 5, 3)
	await page.locator("#propertiesTitle").hover({ force: true })
	await page.mouse.up()
	await app.move(4, 4, 2)
	await expect(page.locator("#selectionRectangle")).toHaveAttribute("width", "0")
})

test("the arrow keys move the canvas after a click on a button and on the canvas", async ({ app, page }) => {
	// the button keeps the focus
	await page.locator("#resetViewButton").click()
	const viewBox = () => page.locator("#canvas").getAttribute("viewBox")
	const reset = await viewBox()
	await app.press("ArrowLeft")
	const moved = await viewBox()
	expect(moved).not.toBe(reset)
	await page.locator("#resetViewButton").focus()
	await app.click(5, 5)
	await app.press("ArrowLeft")
	expect(await viewBox()).not.toBe(moved)
})

test("Enter before the first click places nothing", async ({ app }) => {
	for (const shortcut of ["t", "w", "r"]) {
		await app.press(shortcut)
		await app.press("Enter")
		await app.press("Escape")
		expect(await app.components(), shortcut).toEqual([])
	}
	// and the next text is still placed
	await app.press("t")
	await app.press("Enter")
	await app.click(2, 3)
	await app.click(4, 4)
	await app.press("Escape")
	expect(await app.components()).toHaveLength(1)
})

test("undo while the mouse is held takes back only what it did", async ({ app, page }) => {
	await app.place("g", [2, 3])
	await app.place("g", [6, 3])
	const both = await app.components()

	await app.press("Delete")
	await app.move(2, 2.9)
	await page.mouse.down()
	expect(await app.components()).toHaveLength(1)
	await app.press("Control+z")
	expect(await app.components(), "erasing").toEqual(both)
	await page.mouse.up()
	await app.press("Escape")

	await app.move(2, 2.9)
	await page.mouse.down()
	await app.move(3, 5, 3)
	await app.press("Control+z")
	await page.mouse.up()
	expect(await app.components(), "dragging").toEqual(both)
})

test("a shortcut right after the library closes isn't lost in its search", async ({ app, page }) => {
	const search = page.locator("#componentFilterInput")
	await app.press("q")
	await expect(search).toBeFocused()
	// Everything in one task: the library has started to close, but isn't gone yet
	const pick = () =>
		page.evaluate(() => {
			document.querySelector('.libComponent[title="NMOS"]').dispatchEvent(new MouseEvent("mouseup"))
			return document.activeElement.id
		})
	expect(await pick()).not.toBe("componentFilterInput")
	await page.locator("#leftOffcanvas").waitFor({ state: "hidden" })
	await app.press("Escape")

	// picked while the library still opens: it mustn't take the focus afterwards
	const focused = await page.evaluate(async () => {
		const library = document.getElementById("leftOffcanvas")
		const search = document.getElementById("componentFilterInput")
		let focusedAgain = false
		document.getElementById("addComponentButton").click()
		document.querySelector('.libComponent[title="NMOS"]').dispatchEvent(new MouseEvent("mouseup"))
		search.addEventListener("focus", () => (focusedAgain = true))
		await new Promise((resolve) => library.addEventListener("hidden.bs.offcanvas", resolve, { once: true }))
		// the end of opening has a timer of its own
		await new Promise((resolve) => setTimeout(resolve, 100))
		return focusedAgain
	})
	expect(focused).toBe(false)
	await app.press("g")
	await app.click(3, 3)
	await app.press("Escape")
	expect((await app.components()).map(({ id }) => id)).toEqual(["ground"])
})

test("the snap points stay on a component with an upright text while it is dragged", async ({ app, page }) => {
	// rounding errors of the direction drew these again, with new snap points
	await app.importText("\\draw (0, -3) to[american voltage source] (2.5, -2);")
	await app.press("Escape")
	const distances = () =>
		page.evaluate(() => {
			const box = (element: Element) => element.getBoundingClientRect()
			const text = box(document.querySelector("#canvas .clickBackground"))
			const points = document.querySelectorAll('#canvas > circle[stroke="var(--canvas-handle)"]')
			return Array.from(points, (point) => Math.round(box(point).x - text.x))
		})
	await app.move(1.25, -2.5)
	await page.mouse.down()
	await app.move(1.35, -2.6)
	const first = await distances()
	expect(first).toHaveLength(2)
	for (let i = 2; i <= 30; i++) {
		await app.move(1.25 + i * 0.1, -2.5 - i * 0.07)
		expect(await distances()).toEqual(first)
	}
	await page.mouse.up()
	expect(await distances()).toEqual([])
})

test("an imported path component turns around its own middle", async ({ app }) => {
	await app.importText("\\draw (3, 4) to[american resistor] (7, 4);")
	await app.press("Control+r")
	expect(await app.exportTikz()).toContain("(5, 6) to[american resistor] (5, 2)")
})
