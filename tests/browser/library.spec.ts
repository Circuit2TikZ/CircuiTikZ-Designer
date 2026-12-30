import { LIBRARY } from "../../src/generated/ctikz/library.ts"
import { expect, saveFile, test } from "./app"

const cm = 96 / 2.54
const groups = Map.groupBy(LIBRARY, (component) => component.group)

for (const [group, components] of groups) {
	test(`every component of "${group}" is loaded, drawn, exported and imported again`, async ({ app, page }) => {
		test.setTimeout(60_000)
		const place = (index: number) => ({ x: 3 * (index % 10) * cm, y: -3 * Math.floor(index / 10) * cm })
		const saved = components.map(({ type, id }, index) => {
			const position = place(index)
			return type == "node" ?
					{ type, id, position }
				:	{ type, id, points: [position, { x: position.x + 2 * cm, y: position.y }] }
		})
		await app.importText(saveFile(...saved))
		await expect(page.locator("#importReportModal")).toBeHidden()
		expect((await app.components()).map(({ type, id }) => ({ type, id }))).toEqual(
			components.map(({ type, id }) => ({ type, id }))
		)
		// really drawn: each has at least one visible line, area or text
		const empty = await page
			.locator("#canvas > g.draggable")
			.evaluateAll((all) => all.filter((g) => !(g as SVGGElement).getBBox().width).length)
		expect(empty).toBe(0)

		const svg = await app.exportSvg()
		expect(svg).not.toMatch(/NaN|undefined|var\(/)
		const tikz = await app.exportTikz()
		expect(tikz).not.toMatch(/NaN|undefined/)
		await app.press("Control+a")
		await app.press("Delete")
		await app.importText(tikz)
		await expect(page.locator("#importReportModal")).toBeHidden()
		expect(await app.exportTikz()).toBe(tikz)
	})

	test(`every option of "${group}" can be switched in the panel`, async ({ app, page }) => {
		test.setTimeout(120_000)
		for (const { type, id, options, choices } of components) {
			if (options.length + choices.length == 0) continue
			const position = { x: 4 * cm, y: -4 * cm }
			const points = [position, { x: 6 * cm, y: -4 * cm }]
			await app.importText(saveFile(type == "node" ? { type, id, position } : { type, id, points }))
			// the options are between their heading and the next one
			const changed = await page.locator("#propertiesEntries").evaluate((panel) => {
				const rows = [...panel.children]
				const isHeading = (row: Element) => row.querySelector(".fw-bold") != null
				const start = rows.findIndex((row) => isHeading(row) && row.textContent.trim() == "Options")
				const end = rows.findIndex((row, index) => index > start && isHeading(row))
				let changed = 0
				for (const row of rows.slice(start + 1, end)) {
					for (const input of row.querySelectorAll<HTMLInputElement>("input[type=checkbox]:not(:disabled)")) {
						input.click()
						changed++
					}
					for (const select of row.querySelectorAll("select")) {
						for (const option of select.options) {
							select.value = option.value
							select.dispatchEvent(new Event("change", { bubbles: true }))
							changed++
						}
					}
				}
				return start < 0 ? -1 : changed
			})
			expect(changed, `${id} has options in the panel`).toBeGreaterThan(0)
			const tikz = await app.exportTikz()
			expect(tikz, id).not.toMatch(/NaN|undefined/)
			await app.press("Delete")
			// what the panel exports is understood by the import
			await app.importText(tikz)
			await expect(page.locator("#importReportModal"), id).toBeHidden()
			expect(await app.exportTikz(), id).toBe(tikz)
			await app.press("Delete")
		}
	})
}

// in parts, that run at the same time
const parts = 8
for (let part = 0; part < parts; part++)
	test(`every button of the library starts placing its component, part ${part + 1}`, async ({ app, page }) => {
		test.setTimeout(60_000)
		const titles = await page
			.locator(".libComponent")
			.evaluateAll((all) => all.map((button: HTMLElement) => button.title))
		expect(titles.length).toBeGreaterThan(LIBRARY.length)
		const failed: string[] = []
		for (const [index, title] of titles.entries()) {
			if (index % parts != part) continue
			// without opening the library each time
			await page
				.locator(".libComponent")
				.nth(index)
				.evaluate((button) => button.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })))
			for (const [x, y] of [
				[2, 5],
				[4, 3],
				[5, 5],
			] as const) {
				await app.click(x, y)
			}
			await app.press("Enter")
			await app.press("Escape")
			const count = await page.locator("#canvas > g.draggable").count()
			if (count == 0) failed.push(title)
			await app.press("Control+a")
			await app.press("Delete")
		}
		expect(failed).toEqual([])
	})

const shortcuts = {
	"g": "ground",
	"Alt+g": "tlground",
	"r": "american resistor",
	"Alt+r": "european resistor",
	"c": "capacitor",
	"Alt+c": "curved capacitor",
	"l": "american inductor",
	"Alt+l": "cute inductor",
	"d": "empty diode",
	"b": "npn",
	"Alt+b": "pnp",
	"n": "nmos",
	"Alt+n": "pmos",
	"x": "plain crossing",
	"Alt+x": "jump crossing",
	".": "circ",
	"Alt+.": "ocirc",
}
test("every shortcut in the help places its component", async ({ app }) => {
	const placed: Record<string, string> = {}
	for (const key of Object.keys(shortcuts)) {
		await app.place(key, [2, 5], [4, 5])
		placed[key] = (await app.components())[0]?.id
		await app.press("Control+a")
		await app.press("Delete")
	}
	expect(placed).toEqual(shortcuts)
})

test("the search of the library", async ({ app, page }) => {
	const visible = page.locator(".libComponent:visible")
	await app.press("q")
	const input = page.locator("#componentFilterInput")
	await expect(input).toBeFocused()
	await input.fill("zzzzzz")
	await expect(visible).toHaveCount(0)
	// special characters are no mistakes
	for (const text of ["(", "[", "\\", "*", "+", "?"]) await input.fill(text)
	await input.fill("nmos")
	expect(await visible.count()).toBeGreaterThan(0)
	await expect(page.locator('.libComponent[title="NMOS"]')).toBeVisible()
	await input.fill("")
	await expect(page.locator('.libComponent[title="Short"]')).toBeVisible()
	await page.locator("#leftOffcanvas .btn-close").click()
	await expect(page.locator("#leftOffcanvas")).toBeHidden()
})
