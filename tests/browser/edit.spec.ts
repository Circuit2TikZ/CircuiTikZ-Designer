import { App, expect, saveFile, test } from "./app"

test("a circuit is drawn with the mouse", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await expect(app.panelTitle).toHaveText("Resistor (american)")
	expect(await app.exportTikz()).toContain("\\draw (2, 5) to[american resistor] (4, 5);")
	await app.place("c", [6, 3], [6, 1])

	// a wire that snaps to both, ended with Enter on the number pad, which hotkeys-js sees as another key
	await app.press("w")
	await app.click(4, 5)
	await app.click(6, 3)
	await app.press("NumpadEnter")
	const [resistor, capacitor, wire] = await app.components()
	expect(wire.type).toBe("wire")
	expect(wire.points[0]).toEqual(resistor.points[1])
	expect(wire.points.at(-1)).toEqual(capacitor.points[0])

	// a straight one with Ctrl, ended with a second click on the same point
	await app.click(2, 1)
	await page.keyboard.down("Control")
	await app.click(4, 2)
	await page.keyboard.up("Control")
	await app.click(4, 2)
	await app.press("Escape")
	expect(await app.exportTikz()).toContain("(2, 1) -- (4, 2)")

	// not placed yet
	await app.press("r")
	await app.click(8, 5)
	await app.press("Escape")
	expect(await app.components()).toHaveLength(4)
	await expect(page.locator("#modeDragPan")).toHaveAttribute("aria-pressed", "true")
})

test("undo and redo work after placing and deleting, and update the selection", async ({ app, page }) => {
	// undo and redo go
	{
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
	}
	await app.clear()

	// undo also updates
	{
		await app.place("c", [2, 3], [4, 3])
		// the clipboard can have something of another test, and copying nothing doesn't change it
		await app.press("Control+c")
		await app.place("r", [2, 5], [4, 5])
		await expect(app.panelTitle).toHaveText("Resistor (american)")
		await app.press("Control+z")
		await expect(app.panelTitle).not.toHaveText("Resistor (american)")
		// the component that is gone must not be selected anymore
		await app.press("Control+c")
		await app.press("Control+v")
		await app.press("Enter")
		expect((await app.components()).filter(({ id }) => id == "american resistor")).toEqual([])
	}
	await app.clear()

	// Delete removes
	{
		await app.place("r", [2, 5], [4, 5])
		const before = await app.components()
		await app.press("Delete")
		expect(await app.components()).toEqual([])
		await app.press("Control+z")
		expect(await app.components()).toEqual(before)
	}
})

test("copy, paste and cut", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.press("Control+c")
	await app.press("Control+v")
	await app.press("Enter")
	const [original, copy, ...others] = await app.components()
	expect(others).toEqual([])
	expect(copy.id).toBe(original.id)
	// where the mouse is, not on the original
	expect(copy.points).not.toEqual(original.points)

	await app.press("Control+a")
	await app.press("Control+x")
	expect(await app.components()).toEqual([])
	await app.press("Control+v")
	await app.press("Enter")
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
		await other.press("Enter")
		expect(await other.components()).toMatchObject([{ type: "node", id: "nmos" }])
	}).toPass({ timeout: 5000 })
})

test("undo only removes the last component while the mouse is held on one", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	await app.place("l", [2, 1], [4, 1])
	await app.move(3, 3)
	await page.mouse.down()
	await app.press("Control+z")
	await page.mouse.up()
	expect((await app.components()).map(({ id }) => id)).toEqual(["american resistor", "capacitor"])
})

test("a wire or text that is started during a drag is not in the undo step of the drag", async ({ app, page }) => {
	for (const shortcut of ["w", "t"]) {
		await app.place("c", [2, 3], [4, 3])
		const start = await app.components()
		await app.move(3, 3)
		await page.mouse.down()
		await app.move(3, 5, 4)
		await app.press(shortcut)
		await page.mouse.up()
		// releasing the button was the first click
		await app.click(7, 2)
		if (shortcut == "w") await app.press("Enter")
		await app.press("Escape")
		const [moved, added, ...others] = await app.components()
		expect(moved.points[0].y).toBeLessThan(start[0].points[0].y - 10)
		expect(added.type).toBe(shortcut == "w" ? "wire" : "rect")
		expect(others).toEqual([])

		await app.press("Control+z")
		expect(await app.components()).toEqual([moved])
		await app.press("Control+z")
		expect(await app.components()).toEqual(start)
		await app.clear()
	}
})

test("a component that isn't placed yet isn't saved with the browser tab", async ({ app, page }) => {
	await app.place("c", [2, 3], [4, 3])
	await app.press("r")
	await app.click(2, 5)
	await app.move(3, 2)
	await app.open()
	await expect(page.locator("#components > g.draggable").first()).toBeVisible()
	expect((await app.components()).map(({ id }) => id)).toEqual(["capacitor"])
})

test("nothing is selected after an SVG export", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	await app.exportSvg()
	await expect(app.panelTitle).toHaveText("Nothing selected")
	await app.press("Delete")
	expect(await app.components()).toHaveLength(2)
})

test("a component that was cut doesn't come back as a ghost", async ({ app, page }) => {
	for (const y of [1, 3, 5]) await app.place("c", [2, y], [4, y])
	await app.click(3, 5)
	await app.press("Control+x")
	await expect(app.panelTitle).toHaveText("Nothing selected")
	await expect(app.panel.getByRole("button")).toHaveCount(0)
	const drawn = await page.locator("#components > g:has(path)").count()
	expect(drawn).toBe((await app.components()).length)
})

test("shortcuts do nothing to a component that isn't selected any more", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	// placing something else and stopping deselects it
	await app.press("c")
	await app.press("Escape")
	const before = await app.save()
	for (const key of ["Delete", "Control+r", "Shift+X", "Control+x"]) await app.press(key)
	expect(await app.save()).toBe(before)
})

test("a warning about what was pasted stays until it is closed", async ({ app, page }) => {
	await app.importText("\\draw (2, 5) to[european resistor, v=$u$] (4, 5);")
	await app.press("Control+a")
	await app.press("Control+c")
	// what was copied can't keep its convention, it applies to the whole picture
	const dialog = await app.openDefaults()
	await app.choose("Voltage direction convention", "RP", dialog)
	await dialog.locator("[aria-label=Close]").click()
	await app.dialogClosed("#globalDefaultsModal")
	await app.press("Control+v")
	await app.press("Enter")
	const warning = page.locator("#overlays > [role=alert]")
	await expect(warning).toContainText("convention")
	await app.click(5, 2)
	await expect(warning).toBeVisible()
	await warning.getByRole("button", { name: "Close" }).click()
	await expect(warning).toBeHidden()
})

test("clicks at the same place select the components below each other", async ({ app, page }) => {
	const cm = 96 / 2.54
	const rect = (name: string, x: number, y: number, width: number) => ({
		type: "rect",
		name,
		position: { x: x * cm, y: -y * cm },
		size: { x: width * cm, y: 2 * cm },
		fill: { color: "#ffffff", opacity: 1 },
	})
	// the last one is on top. Only "other" isn't above the middle of the stack.
	await app.importText(
		saveFile(
			rect("bottom", 5, 4, 6),
			{ type: "group", name: "group", components: [rect("a", 5, 4, 3), rect("b", 5, 4, 2.5)] },
			rect("top", 5, 4, 2),
			rect("other", 7.5, 4, 0.5)
		)
	)
	await app.resetView()
	const deselect = () => app.click(1, 1)
	await deselect()
	const selected = async () => {
		const title = await app.panelTitle.textContent()
		if (title === "Nothing selected") return null
		return (await app.property("Name").count()) ? app.property("Name").inputValue() : title
	}
	const places = async () =>
		Object.fromEntries((await app.components()).map(({ name, position }) => [name, position])) as Record<
			string,
			{ x: number; y: number }
		>

	// from the top to the bottom, and again
	const names: string[] = []
	for (let i = 0; i < 4; i++) {
		await app.click(5, 4.1)
		names.push(await selected())
	}
	expect(names).toEqual(["top", "Group", "bottom", "top"])
	// somewhere else, it starts at the top
	await app.click(5, 4.1)
	expect(await selected()).toBe("Group")
	await app.click(5.3, 4.3)
	expect(await selected()).toBe("top")
	// also after something else was selected
	await deselect()
	await app.click(5.3, 4.3)
	expect(await selected()).toBe("top")

	// a buried one is dragged without the ones above it
	await app.click(5.3, 4.3)
	await app.click(5.3, 4.3)
	expect(await selected()).toBe("bottom")
	const before = await places()
	await app.drag([5.3, 4.3], [5.3, 5.3])
	const after = await places()
	expect(after.bottom.y).toBeCloseTo(before.bottom.y - cm, 0)
	expect({ ...after, bottom: null }).toEqual({ ...before, bottom: null })
	await app.press("Control+z")
	expect(await places()).toEqual(before)

	// but one that wasn't there is dragged as always
	await deselect()
	await app.click(5, 4.1)
	await app.click(5, 4.1)
	await app.click(5, 4.1)
	expect(await selected()).toBe("bottom")
	await app.drag([7.5, 4.1], [7.5, 5.1])
	const moved = await places()
	expect(moved.other.y).toBeLessThan(before.other.y)
	expect({ ...moved, other: null }).toEqual({ ...before, other: null })

	// with several selected, a click still chooses what the others are aligned to
	await app.press("Control+a")
	for (let i = 0; i < 2; i++) {
		await app.click(5, 4.1)
		await expect(app.panelTitle).toHaveText("4 components")
	}
	await deselect()
	await page.keyboard.down("Shift")
	await app.click(5, 4.1)
	await app.click(5, 4.1)
	await page.keyboard.up("Shift")
	expect(await selected()).toBe("top")
})
