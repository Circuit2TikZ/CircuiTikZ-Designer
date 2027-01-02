import type { Locator } from "@playwright/test"
import { expect, test } from "./app"

test("the theme and the grid are kept after a reload", async ({ app, page }) => {
	// components snap to the grid that
	{
		await app.panel.getByRole("slider", { name: "Cell size" }).press("ArrowRight")
		await app.panel.getByRole("slider", { name: "Subdivisions" }).press("Home")
		await expect(app.panel).toContainText("1 × 2 cm")
		await app.place("r", [2.3, 4.2], [6.3, 3.8])
		expect(await app.exportTikz()).toContain("(2, 4) to[american resistor] (6, 4)")
		await app.open()
		await expect.poll(() => app.exportTikz()).toContain("(6, 4)")
		await app.press("Escape")
		await expect(app.panel).toContainText("1 × 2 cm")
	}
	await app.clear()

	// the theme is kept
	{
		const theme = () => page.locator("html").getAttribute("data-theme")
		const before = await theme()
		await page.locator("#themeButton").click()
		expect(await theme()).not.toBe(before)
		const changed = await theme()
		await app.open()
		expect(await theme()).toBe(changed)
		const other = changed == "dark" ? "Light theme" : "Dark theme"
		await expect(page.locator("#themeButton")).toHaveAccessibleName(other)
	}
})

test("the view is zoomed, moved, fitted and reset", async ({ app, page }) => {
	const viewBox = () => page.locator("#canvas").getAttribute("viewBox")
	const width = async () => Number((await viewBox()).split(" ")[2])
	/** rounded, zooming isn't exact */
	const rounded = async () => (await viewBox()).split(" ").map((n) => Math.round(Number(n) * 1000) / 1000)
	const start = await rounded()
	// the arrow keys move it, too, if nothing is selected
	await app.press("ArrowLeft")
	expect(await rounded()).not.toEqual(start)
	await app.press("ArrowRight")
	expect(await rounded()).toEqual(start)
	await app.move(4, 4)
	const before = await width()
	await page.mouse.wheel(0, -300)
	await expect.poll(width).toBeLessThan(before)

	const zoomed = await viewBox()
	await page.mouse.down({ button: "right" })
	await app.move(5, 5, 3)
	await page.mouse.up({ button: "right" })
	expect(await viewBox()).not.toBe(zoomed)

	await page.locator("#resetViewButton").click()
	expect(await rounded()).toEqual(start)
	await app.importText("\\draw (50, 50) to[american resistor] (52, 50);")
	await app.resetView()
	await app.click(5, 5)
	await page.locator("#fitViewButton").click()
	const [x, y, w, h] = (await viewBox()).split(" ").map(Number)
	const cm = 96 / 2.54
	expect(x).toBeLessThan(50 * cm)
	expect(x + w).toBeGreaterThan(52 * cm)
	expect(y).toBeLessThan(-50 * cm)
	expect(y + h).toBeGreaterThan(-50 * cm)
})

test("exported code is copied, and saved with the design name, which is also the title", async ({
	app,
	page,
	context,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"])
	const name = app.property("Design name")
	await app.fill(name, "My filter 2")
	await expect(page).toHaveTitle("My filter 2 - CircuiTikZ Designer")
	await page.locator("#exportCircuiTikZButton").click()
	await page.locator("#copyExportedContent").click()
	const code = await page.locator("#exportedContent").inputValue()
	expect(code).toContain("tikzpicture")
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(code)
	await page.getByRole("radio", { name: ".tex" }).click()
	const downloading = page.waitForEvent("download")
	await page.locator("#exportModalSave").click()
	expect((await downloading).suggestedFilename()).toBe("My_filter_2.tex")
	await page.locator("#exportModal [aria-label=Close]").click()
	// until then, shortcuts do nothing
	await expect(page.locator("#exportModal")).toHaveCount(0)
	// an empty circuit is forgotten with its name
	await app.place("r", [2, 5], [4, 5])
	expect(await app.components()).toHaveLength(1)
	await app.open()
	await expect(page).toHaveTitle("My filter 2 - CircuiTikZ Designer")
})

test("the SVG is exported for a dark background", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await page.locator("#exportSVGButton").click()
	const content = page.locator("#exportedContent")
	await expect(content).toHaveValue(/#000/)
	await page.getByRole("radio", { name: "Dark" }).click()
	await expect(content).toHaveValue(/#fff/)
	await expect(content).not.toHaveValue(/<rect/)
	await page.locator("#exportSVGBackgroundSwitch").check()
	await expect(content).toHaveValue(/<rect[^>]*fill="#000000"/)
	await page.getByRole("button", { name: "Background color" }).click()
	const hex = page.getByRole("textbox", { name: "Color code" })
	await hex.fill("#123")
	await hex.blur()
	await expect(content).toHaveValue(/fill="#112233"/)
	// a wrong one is reset
	await hex.fill("nonsense")
	await hex.blur()
	await expect(hex).toHaveValue("#112233")
})

test("global defaults are used, exported, undone and reset", async ({ app, page }) => {
	await app.importText("\\draw (2, 5) to[american resistor, v=$u$] (4, 5);")
	const before = await app.exportTikz()
	expect(before).not.toContain("ctikzset")
	const dialog = await app.openDefaults()
	await app.choose("Voltage style", "American", dialog)
	await dialog.locator("[aria-label=Close]").click()
	await expect(dialog).toBeHidden()
	expect(await app.exportTikz()).toContain("\\ctikzset{voltage=american}")
	await app.press("Control+z")
	expect(await app.exportTikz()).toBe(before)
	await app.press("Control+y")

	// a popup in the dialog: Escape only closes the popup
	await app.openDefaults()
	await dialog.getByRole("tab", { name: "Classes" }).click()
	await dialog.getByRole("button", { name: "resistors/fill" }).first().click()
	await page.getByRole("button", { name: "#ff8000" }).click()
	await app.press("Escape")
	await dialog.locator("[aria-label=Close]").click()
	await expect(dialog).toBeHidden()
	expect(await app.exportTikz()).toContain("resistors/fill={rgb,255:red,255;green,128;blue,0}")

	await app.openDefaults()
	await dialog.getByRole("tab", { name: "Document" }).click()
	await expect(app.list("Voltage style", dialog)).toContainText("American")
	await dialog.locator("#globalDefaultsReset").click()
	// Escape only closes the question
	await app.press("Escape")
	await expect(dialog).toBeVisible()
	await dialog.locator("#globalDefaultsReset").click()
	await page.locator("#globalDefaultsConfirmReset").getByRole("button", { name: "Reset all" }).click()
	await dialog.locator("[aria-label=Close]").click()
	expect(await app.exportTikz()).toBe(before)
})

test("the document font size is saved and noted in the export", async ({ app, page }) => {
	await app.place("t", [2, 5], [6, 3])
	await app.choose("Document font size", "12pt", await app.openDefaults())
	await page.locator("#globalDefaultsModal [aria-label=Close]").click()
	expect(await app.exportTikz()).toContain("% This diagram was designed for a 12pt")
	expect(JSON.parse(await app.save()).settings).toEqual({ baseFontSize: 12 })
	await app.open()
	await expect.poll(async () => JSON.parse(await app.save()).settings).toEqual({ baseFontSize: 12 })
})

test("shortcuts don't change the circuit behind an open dialog", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	const before = await app.save()
	await page.locator("#helpButton").click()
	await expect(page.locator("#helpModal")).toBeVisible()
	for (const key of ["Delete", "Control+x", "Control+r", "r", "w"]) await app.press(key)
	await page.locator("#helpModal [aria-label=Close]").first().click()
	await expect(page.locator("#helpModal")).toBeHidden()
	expect(await app.save()).toBe(before)
})

test("dropdowns show what their entries look like", async ({ app, page }) => {
	const pictures = async (list: Locator) => {
		await list.click()
		const entries = page.getByRole("option")
		await expect(entries.first()).toBeVisible()
		const found = await entries.evaluateAll((all) =>
			// without the ids of the clipping paths
			all.map((entry) => entry.querySelector("svg")?.innerHTML.replace(/thumbnail-\d+/g, "") ?? "")
		)
		await page.keyboard.press("Escape")
		await expect(entries).toHaveCount(0)
		return found
	}
	await app.importText("\\draw (2, 4) to[european resistor, v=$U$] (6, 4);")
	const [none, ...poles] = await pictures(app.list("Start"))
	expect(none).toBe("")
	expect(new Set(poles).size).toBe(6)
	await app.tab("Annotations")
	const [byDefault, ...styles] = await pictures(app.list("Style"))
	expect(new Set(styles).size).toBe(4)
	expect(styles).toContain(byDefault)
	await app.press("Escape")

	// an option of a component, here for all
	const dialog = await app.openDefaults()
	await dialog.getByRole("tab", { name: "Options" }).click()
	expect(new Set(await pictures(dialog.getByLabel("Not symbol"))).size).toBe(3)
})
