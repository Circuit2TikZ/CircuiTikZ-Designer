import { readFile } from "node:fs/promises"
import { expect, saveFile, test } from "./app"

const circuit = String.raw`\begin{tikzpicture}
	\draw (1, 4) to[american resistor, l={$R_1$}] (3, 4);
	\draw (3, 4) -| (5, 2);
	\node[nmos] at (5, 1) {};
	\node[ground] at (1, 4) {};
\end{tikzpicture}`

test("a saved file is loaded again without changes", async ({ app, page }, testInfo) => {
	await app.importText(circuit)
	const saved = await app.save()
	expect(JSON.parse(saved).components).toHaveLength(4)

	await page.locator("#saveButton").click()
	const downloading = page.waitForEvent("download")
	await page.locator("#exportModalSave").click()
	const download = await downloading
	expect(download.suggestedFilename()).toBe("Circuit.json")
	const file = testInfo.outputPath("Circuit.json")
	await download.saveAs(file)
	expect(await readFile(file, "utf8")).toBe(saved)
	await page.locator("#exportModal [aria-label=Close]").click()
	await app.dialogClosed("#exportModal")

	await app.press("Control+a")
	await app.press("Delete")
	expect(await app.components()).toEqual([])

	await page.locator("#loadButton").click()
	await page.locator("#file-input").setInputFiles(file)
	// only the open tab is there
	await expect(page.locator("#pasteTextArea")).toBeHidden()
	await page.locator("#loadJSONButton").click()
	await app.dialogClosed("#loadModal")
	expect(await app.save()).toBe(saved)
	expect(await app.hasReport()).toBe(false)
})

test("the circuit and the grid switch are still there after a reload", async ({ app, page }) => {
	// the switch is there if nothing is selected
	await app.toggle("Grid").click()
	await expect(page.locator("#grid")).toBeHidden()
	await app.place("r", [2, 5], [4, 5])
	const saved = await app.save()

	await app.open()
	await expect.poll(() => app.save()).toBe(saved)
	await expect(page.locator("#grid")).toBeHidden()
	await expect(app.toggle("Grid")).not.toBeChecked()
})

test("the import report names what can't be imported", async ({ app, page }) => {
	await app.importText("\\draw (0, 0) to[american resistor] (2, 0);\n\\node[notasymbol] at (3, 3) {};")
	await expect(page.locator("#importReportModal")).toBeVisible()
	await expect(page.locator("#importReportDiagnostics")).toContainText("notasymbol")
	await page.locator("#importReportModal [aria-label=Close]").click()
	expect((await app.components())[0]).toMatchObject({ id: "american resistor" })
})

test("the exported SVG is a valid image without references to the app", async ({ app, page }) => {
	await app.importText(circuit)
	const svg = await app.exportSvg()
	const result = await page.evaluate((svg) => {
		const document = new DOMParser().parseFromString(svg, "image/svg+xml")
		const references = [...document.querySelectorAll("use")].map(
			(use) => use.getAttribute("href") ?? use.getAttribute("xlink:href")
		)
		return {
			error: document.querySelector("parsererror")?.textContent,
			missing: references.filter((id) => !document.getElementById(id.slice(1))),
			references: references.length,
			shapes: document.querySelectorAll("path, line, polyline, polygon").length,
		}
	}, svg)
	expect(result.error).toBeUndefined()
	expect(result.missing).toEqual([])
	// the letters of the label
	expect(result.references).toBeGreaterThan(0)
	expect(result.shapes).toBeGreaterThan(0)
	expect(svg).not.toContain("var(")
})

test("texts from a file never run code", async ({ app, page }) => {
	// without spaces, because texts are drawn word by word
	const attack = "<img/src=x/onerror=window.attacked=true>"
	const position = { x: 100, y: -100 }
	const attacks = [
		{ type: "rect", position, size: { x: 100, y: 50 }, stroke: { width: "0.4pt" }, text: { text: attack } },
		// shown as an unknown component
		{ type: "node", id: attack, position },
		{ type: "node", id: "nmos", position, label: { value: "\\href{javascript:window.attacked=true}{x}" } },
	]
	for (const [index, component] of attacks.entries()) {
		// the imported component is selected, so the panel shows its texts, too
		await app.importText(saveFile(component))
		if (component.id == attack) {
			await page.locator("#importReportModal [aria-label=Close]").click()
			await expect(app.panelTitle).not.toHaveText("Nothing selected")
		}
		expect(await app.components()).toHaveLength(index + 1)
	}

	// the text and the link are drawn, but do nothing
	await expect(page.locator("#canvas tspan", { hasText: "onerror" }).first()).toBeAttached()
	await expect(page.locator("#canvas a").first()).toBeAttached()
	const links = await page
		.locator("#canvas a")
		.evaluateAll((all) => all.flatMap((link) => [...link.attributes].map(({ value }) => value)))
	expect(links.filter((value) => value.startsWith("javascript"))).toEqual([])
	expect(await page.locator("img[onerror]").count()).toBe(0)
	expect(await page.evaluate(() => "attacked" in window)).toBe(false)
})

test("formulas from a file load nothing, don't leave the app and take no IDs of the page", async ({ app, page }) => {
	const requests: string[] = []
	await page.route(/example\.com/, (route) => {
		requests.push(route.request().url())
		return route.fulfill({ body: "" })
	})
	const url = "https://example.com/"
	const formulas = [
		`\\style{background:url(${url}a);fill:url(${url}b#a)}{x}`,
		`\\style{background:u\\72l(${url}c)}{x}`,
		`\\style{background:image-set("${url}d" 1x)}{x}`,
		`\\color{url(${url}e)}x`,
		`\\bbox[background:url(${url}f)]{x}`,
		"\\cssId{overlays}{x}",
		"\\class{turnAngle}{x}",
		`\\href{${url}link}{xxxxxx}`,
		// harmless ones stay
		"\\style{fill:rgb(1, 2, 3)}{x}",
		"\\bbox[#abcdef]{x}",
	]
	const components = formulas.map((value, i) => ({
		type: "node",
		id: "nmos",
		position: { x: 80 + 100 * (i % 4), y: -80 - 100 * Math.floor(i / 4) },
		label: { value },
	}))
	await app.importText(saveFile(...components))
	expect(await app.components()).toHaveLength(formulas.length)

	const canvas = page.locator("#components")
	await expect(canvas.locator("#overlays, .turnAngle")).toHaveCount(0)
	const markup = await canvas.evaluate((element) => element.innerHTML)
	expect(markup).not.toMatch(/url\(|image-set/)
	expect(markup).toContain("rgb(1, 2, 3)")
	expect(markup).toContain("#abcdef")

	// the link only works in the exported SVG
	const address = page.url()
	const pages = page.context().pages().length
	await app.press("Escape")
	const link = await canvas.locator("a").boundingBox()
	for (const button of ["left", "middle"] as const) {
		await page.mouse.click(link.x + link.width / 2, link.y + link.height / 2, { button })
	}
	await page.waitForTimeout(200)
	expect(page.url()).toBe(address)
	expect(page.context().pages()).toHaveLength(pages)
	const svg = await app.exportSvg()
	expect(svg).toContain(`${url}link`)
	expect(svg).not.toMatch(/url\(https?:/)
	expect(requests).toEqual([])
})
