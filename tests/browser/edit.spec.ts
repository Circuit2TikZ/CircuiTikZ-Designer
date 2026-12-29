import { App, expect, saveFile, test } from "./app"

test("undo and redo go through every step", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	await app.place("l", [2, 1], [4, 1])
	const all = await app.components()
	expect(all).toHaveLength(3)

	await app.press("Control+z")
	expect(await app.components()).toEqual(all.slice(0, 2))
	await page.locator("#undoButton").click()
	expect(await app.components()).toEqual(all.slice(0, 1))
	await page.locator("#redoButton").click()
	await app.press("Control+y")
	expect(await app.components()).toEqual(all)
})

test("the first step in a new tab can be undone", async ({ app }) => {
	// Known bug: a new tab doesn't record its empty canvas as the first undo state. This test then "passes
	// unexpectedly" when the bug is fixed: remove this line.
	test.fail()
	await app.place("r", [2, 5], [4, 5])
	await app.press("Control+z")
	expect(await app.components()).toEqual([])
})

test("undo also updates the selection and the properties panel", async ({ app }) => {
	await app.place("c", [2, 3], [4, 3])
	await app.place("r", [2, 5], [4, 5])
	await expect(app.panelTitle).toHaveText("Resistor (american)")
	await app.press("Control+z")
	await expect(app.panelTitle).not.toHaveText("Resistor (american)")
	// the component that is gone must not be selected anymore
	await app.press("Control+c")
	await app.press("Control+v")
	expect((await app.components()).filter(({ id }) => id == "american resistor")).toEqual([])
})

test("Delete removes the selection and can be undone", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	const before = await app.components()
	await app.press("Delete")
	expect(await app.components()).toEqual([])
	await app.press("Control+z")
	expect(await app.components()).toEqual(before)
})

test("a component is rotated", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.press("Control+r")
	expect(await app.exportTikz()).toContain("\\draw (3, 6) to[american resistor] (3, 4);")
})

test("a wire is flipped", async ({ app }) => {
	await app.importText("\\draw (1, 1) -- (3, 2);")
	await app.press("Shift+X")
	expect(await app.exportTikz()).toContain("(1, 2) -- (3, 1)")
})

test("a label is changed in the panel", async ({ app, page }) => {
	await app.importText("\\draw (1, 1) to[american resistor, l={$R_1$}] (3, 1);")
	const inputs = page.locator("#propertiesEntries input")
	const index = await inputs.evaluateAll((all: HTMLInputElement[]) => all.findIndex(({ value }) => value == "R_1"))
	await inputs.nth(index).fill("R_2")
	await inputs.nth(index).blur()
	expect(await app.exportTikz()).toContain("$R_2$")
	await app.press("Control+z")
	expect(await app.exportTikz()).toContain("$R_1$")
})

test("copy, paste and cut", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.press("Control+c")
	await app.press("Control+v")
	const [original, copy, ...others] = await app.components()
	expect(others).toEqual([])
	expect(copy.id).toBe(original.id)
	// next to the original, not on it
	expect(copy.points).not.toEqual(original.points)

	await app.press("Control+a")
	await app.press("Control+x")
	expect(await app.components()).toEqual([])
	await app.press("Control+v")
	expect(await app.components()).toHaveLength(2)
})

test("components are pasted into another tab", async ({ app, context }) => {
	const other = new App(await context.newPage())
	await other.open()
	await app.page.bringToFront()
	await app.importText(saveFile({ type: "node", id: "nmos", position: { x: 100, y: -100 } }))
	await app.press("Control+c")
	await other.page.bringToFront()
	await expect(async () => {
		await other.press("Control+v")
		expect(await other.components()).toMatchObject([{ type: "node", id: "nmos" }])
	}).toPass({ timeout: 5000 })
})
