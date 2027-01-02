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
	await expect(page.locator("#components > g.draggable :is(use, text)").first()).toBeAttached({ timeout: 500 })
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

test("the snap points stay on a component with an upright text while it is dragged", async ({ app, page }) => {
	// rounding errors of the direction drew these again, with new snap points
	await app.importText("\\draw (0, -3) to[american voltage source] (2.5, -2);")
	await app.press("Escape")
	const distances = () =>
		page.evaluate(() => {
			const box = (element: Element) => element.getBoundingClientRect()
			const text = box(document.querySelector("#canvas .clickBackground"))
			const points = document.querySelectorAll('#marks > circle[stroke="var(--canvas-handle)"]')
			return Array.from(points, (point) => box(point).x - text.x)
		})
	// the whole drag has to be inside the window: Firefox sends no events outside
	await app.move(1.25, -2.5)
	for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 500)
	await app.move(1.25, -2.5)
	await page.mouse.down()
	await app.move(1.35, -2.6)
	const first = await distances()
	expect(first).toHaveLength(2)
	for (let i = 2; i <= 30; i++) {
		await app.move(1.25 + i * 0.1, -2.5 - i * 0.07)
		const now = await distances()
		expect(now).toHaveLength(2)
		// Firefox rounds the positions a bit
		now.forEach((distance, j) => expect(distance).toBeCloseTo(first[j], 0))
	}
	await page.mouse.up()
	expect(await distances()).toEqual([])
})

test("an imported path component turns around its own middle", async ({ app }) => {
	await app.importText("\\draw (3, 4) to[american resistor] (7, 4);")
	await app.press("Control+r")
	expect(await app.exportTikz()).toContain("(5, 6) to[american resistor] (5, 2)")
})

test("the marks for snapping, the cursor and the handles are drawn above filled components", async ({ app, page }) => {
	// each filled component covers what is drawn before it
	const covered = () =>
		page.evaluate(() => {
			const marks = document.querySelectorAll(
				"#canvas circle[stroke^='var(--canvas-']:not([data-handle] *), #snapCursorUse, #canvas [data-handle], #canvas .selectionElement"
			)
			const last = [...document.querySelectorAll("#canvas g.draggable")].at(-1)
			const isBelow = (mark: Element) =>
				Boolean(mark.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING)
			return { marks: marks.length, below: [...marks].filter(isBelow).length }
		})
	const isNothingCovered = async (atLeast: number) => {
		const { marks, below } = await covered()
		expect(marks).toBeGreaterThanOrEqual(atLeast)
		expect(below).toBe(0)
	}
	await app.importText("\\draw[fill=red] (1, 1) rectangle (4, 3);\n\\draw[fill=blue] (5, 1) rectangle (8, 3);")
	await app.press("Escape")

	// a wire that is started: the 9 points of each rectangle, and the cursor
	await app.press("w")
	await app.move(2, 2)
	await isNothingCovered(19)
	await app.click(2, 2)
	await app.move(3, 2.5)
	await isNothingCovered(19)
	await app.press("Escape")

	// a component that is added while another one has handles
	await app.click(1.5, 2.5)
	await isNothingCovered(1)
	await app.press("Control+c")
	await app.press("Control+v")
	await app.press("Enter")
	await isNothingCovered(1)
})
