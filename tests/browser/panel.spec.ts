import { expect, test } from "./app"

test("the style of a component is changed, each as one undo step", async ({ app }) => {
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
})

test("a color is changed and switched off again", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.property("Color", "input[type=checkbox]").check()
	await app.property("Color", "input[type=color]").fill("#ff0000")
	expect(await app.exportTikz()).toMatch(/color=\{?rgb,255:red,255;green,0;blue,0/)
	await app.property("Color", "input[type=checkbox]").uncheck()
	expect(await app.exportTikz()).not.toContain("rgb")
})

test("options of a symbol are changed", async ({ app }) => {
	await app.place("n", [4, 4])
	await app.property("bodydiode", "input").check()
	expect(await app.exportTikz()).toContain("bodydiode")
	await app.property("bodydiode", "button").click()
	expect(await app.exportTikz()).toContain("\\node[nmos] at")
})

test("two components can't have the same name", async ({ app }) => {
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
})

test("several components are changed at once", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	await app.press("Control+a")
	await expect(app.panelTitle).toHaveText("Selection")
	await app.fill(app.property("Line width", "input[type=number]"), "2")
	expect((await app.exportTikz()).match(/line width=2pt/g)).toHaveLength(2)
	await app.press("Control+z")
	expect(await app.exportTikz()).not.toContain("line width")
})

test("the text of a box is changed", async ({ app, page }) => {
	await app.place("t", [2, 5], [6, 3])
	await app.fill(page.locator("#propertiesEntries textarea"), "50% of $\\frac{a}{b}$ & more")
	await expect(page.locator("#canvas tspan", { hasText: "50%" }).first()).toBeAttached()
	expect(await app.exportTikz()).toContain("50\\% of $\\frac{a}{b}$ \\& more")
})

test("keys in a text field only change the text", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.label.click()
	await app.page.keyboard.type("rwxgn")
	for (const key of ["Backspace", "Delete", "ArrowLeft", "Enter"]) await app.press(key)
	await expect(app.label).toHaveValue("rwxg")
	await app.label.blur()
	const components = await app.components()
	expect(components).toHaveLength(1)
	expect(components[0]).toMatchObject({ label: { value: "rwxg" } })
})

for (const formula of [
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
]) {
	test(`a label with the formula ${formula.slice(0, 20)} breaks nothing`, async ({ app }) => {
		await app.place("r", [2, 5], [4, 5])
		await app.fill(app.label, formula)
		const saved = await app.save()
		await app.exportTikz()
		await app.exportSvg()
		// it can be corrected
		await app.press("Control+a")
		await app.fill(app.label, "R_1")
		expect(await app.exportTikz()).toContain("$R_1$")
		await app.press("Control+z")
		expect(await app.save()).toBe(saved)
	})
}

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
