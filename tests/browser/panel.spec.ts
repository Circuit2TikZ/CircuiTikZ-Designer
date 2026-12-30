import { expect, test } from "./app"

test("style, color and options are changed, also of several components at once", async ({ app }) => {
	// the style of a component
	{
		await app.place("r", [2, 5], [4, 5])
		await app.fill(app.property("Line width", "input[type=number]"), "1.5")
		await app.fill(app.property("Scale", "input[type=number]"), "2")
		await app.property("Mirror", "input").check()
		const [resistor] = await app.components()
		expect(resistor.mirror).toBe(true)
		const tikz = await app.exportTikz()
		expect(tikz).toContain("line width=1.5pt")
		expect(tikz).toContain("mirror")

		await app.press("Control+z")
		expect(await app.exportTikz()).not.toContain("mirror")
		expect(await app.exportTikz()).toContain("line width=1.5pt")
	}
	await app.clear()

	// a color is changed
	{
		await app.place("r", [2, 5], [4, 5])
		await app.property("Color", "input[type=checkbox]").check()
		await app.property("Color", "input[type=color]").fill("#ff0000")
		expect(await app.exportTikz()).toMatch(/color=\{?rgb,255:red,255;green,0;blue,0/)
		await app.property("Color", "input[type=checkbox]").uncheck()
		expect(await app.exportTikz()).not.toContain("rgb")
	}
	await app.clear()

	// options of a symbol
	{
		await app.place("n", [4, 4])
		await app.property("bodydiode", "input").check()
		expect(await app.exportTikz()).toContain("bodydiode")
		await app.property("bodydiode", "button").click()
		expect(await app.exportTikz()).toContain("\\node[nmos] at")
	}
	await app.clear()

	// several components are changed
	{
		await app.place("r", [2, 5], [4, 5])
		await app.place("c", [2, 3], [4, 3])
		await app.press("Control+a")
		await expect(app.panelTitle).toHaveText("Selection")
		await app.fill(app.property("Line width", "input[type=number]"), "2")
		expect((await app.exportTikz()).match(/line width=2pt/g)).toHaveLength(2)
		await app.press("Control+z")
		expect(await app.exportTikz()).not.toContain("line width")
	}
})

test("names stay unique, and typing changes only the text", async ({ app, page }) => {
	// two components can't
	{
		await app.importText("\\node[circ] (A) at (2, 2) {}; \\node[circ] (B) at (4, 2) {};")
		await app.resetView()
		await app.click(6, 6)
		await app.click(4, 2)
		const name = app.property("Name")
		await expect(name).toHaveValue("B")
		await name.fill("A")
		await expect(name).toHaveClass(/is-invalid/)
		await name.blur()
		await expect(name).toHaveValue("B")
		expect((await app.components()).map((component) => component.name)).toEqual(["A", "B"])
	}
	await app.clear()

	// the text of a box
	{
		await app.place("t", [2, 5], [6, 3])
		await app.fill(page.locator("#propertiesEntries textarea"), "50% of $\\frac{a}{b}$ & more")
		await expect(page.locator("#canvas tspan", { hasText: "50%" }).first()).toBeAttached()
		expect(await app.exportTikz()).toContain("50\\% of $\\frac{a}{b}$ \\& more")
	}
	await app.clear()

	// keys in a text field
	{
		await app.place("r", [2, 5], [4, 5])
		await app.label.click()
		await app.page.keyboard.type("rwxgn")
		for (const key of ["Backspace", "Delete", "ArrowLeft", "Enter"]) await app.press(key)
		await expect(app.label).toHaveValue("rwxg")
		await app.label.blur()
		const components = await app.components()
		expect(components).toHaveLength(1)
		expect(components[0]).toMatchObject({ label: { value: "rwxg" } })
	}
})

test("a label with a wrong or strange formula breaks nothing and can be corrected", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	const formulas = [
		"\\frac{1",
		"{",
		"\\",
		"}",
		"\\unknown",
		"a^b^c",
		"%",
		"\\begin{matrix}",
		"x".repeat(500),
		"äΩ→😀",
	]
	for (const formula of formulas) {
		await app.fill(app.label, formula)
		expect((await app.components())[0].label, formula).toMatchObject({ value: formula })
		await app.exportTikz()
	}
	await app.exportSvg()
	await app.press("Control+a")
	await app.fill(app.label, "R_1")
	expect(await app.exportTikz()).toContain("$R_1$")
	await app.press("Control+z")
	expect((await app.components())[0].label).toMatchObject({ value: formulas.at(-1) })
})

test("a tooltip is shown for a property", async ({ app, page }) => {
	await app.place("n", [4, 4])
	await app.button("Rotate 90° CW").hover()
	await expect(page.locator(".tooltip")).toContainText("clockwise")
	await app.move(2, 2)
	await expect(page.locator(".tooltip")).toHaveCount(0)
})

test("changed labels leave no glyphs behind", async ({ app, page }) => {
	const glyphs = () => page.locator("#canvas").evaluate((canvas) => canvas.querySelectorAll("defs path").length)
	await app.place("r", [2, 5], [4, 5])
	const before = await glyphs()
	await app.fill(app.label, "R_{12}")
	const once = await glyphs()
	expect(once).toBeGreaterThan(before)
	for (let i = 0; i < 5; i++) {
		await app.press("Control+z")
		await app.press("Control+y")
	}
	expect(await glyphs()).toBe(once)
	await app.press("Control+a")
	await app.press("Delete")
	expect(await glyphs()).toBe(before)
})

test("numbers change a component and its pins, and come back from the exported code", async ({ app }) => {
	await app.importText("\\node[rotary switch <->=4 in 60 wiper 20] at (4,4) {};")
	expect(await app.hasReport()).toBe(false)
	const contacts = () => app.page.locator("#canvas > g.draggable use, #canvas > g.draggable path").count()
	const before = await contacts()
	const start = await app.components()
	const positions = app.property("Positions", 'input[type="number"]')
	await expect(positions).toHaveValue("4")
	await app.fill(positions, "9")
	await app.fill(app.property("Wiper angle", 'input[type="number"]'), "-45")
	expect(await contacts()).toBeGreaterThan(before)
	const changed = await app.components()
	expect(changed[0].options).toEqual({
		"multipoles/rotary/channels": 9,
		"multipoles/rotary/angle": 60,
		"multipoles/rotary/wiper": -45,
		"multipoles/rotary/arrow": "both",
	})

	// a wire snaps to the third contact, 30 degrees up, which isn't on the grid
	const tikz = await app.exportTikz()
	await app.resetView()
	await app.press("w")
	await app.click(7, 4)
	await app.click(4.36, 4.38)
	await app.press("Enter")
	await app.press("Escape")
	const wire = (await app.components())[1]
	expect((-wire.points.at(-1).y / 96) * 2.54).toBeCloseTo(4.363, 2)

	for (let i = 0; i < 3; i++) await app.press("Control+z")
	expect(await app.components()).toEqual(start)
	await app.clear()
	await app.importText(tikz)
	expect(await app.hasReport()).toBe(false)
	expect(await app.components()).toEqual(changed)
})
