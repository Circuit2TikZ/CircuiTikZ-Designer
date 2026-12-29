import { expect, test } from "./app"

test("a path symbol is placed with two clicks", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await expect(app.panelTitle).toHaveText("Resistor (american)")
	expect(await app.exportTikz()).toContain("\\draw (2, 5) to[american resistor] (4, 5);")
})

test("a component is found in the library and placed with a click", async ({ app, page }) => {
	await page.locator("#addComponentButton").click()
	await page.locator("#componentFilterInput").fill("op amp")
	await expect(page.locator('.libComponent[title="NMOS"]')).toBeHidden()
	await page.locator('.libComponent[title="Operational amplifier"]').click()
	await expect(page.locator("#leftOffcanvas")).toBeHidden()
	await app.click(5, 4)
	await app.press("Escape")

	const components = await app.components()
	expect(components).toHaveLength(1)
	expect(components[0]).toMatchObject({ type: "node", id: "op amp" })
})

test("a wire connects two components", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [6, 3], [6, 1])
	await app.press("w")
	await app.click(4, 5)
	await app.click(6, 3)
	// Enter ends the wire
	await app.press("Enter")
	await app.press("Escape")

	const [resistor, capacitor, wire] = await app.components()
	expect(wire.type).toBe("wire")
	expect(wire.points[0]).toEqual(resistor.points[1])
	expect(wire.points.at(-1)).toEqual(capacitor.points[0])
	await expect(page.locator("#modeDragPan")).toHaveClass(/selected/)
})

test("Escape cancels a component that isn't placed yet", async ({ app }) => {
	await app.press("r")
	await app.click(2, 5)
	await app.press("Escape")
	expect(await app.components()).toEqual([])
})
