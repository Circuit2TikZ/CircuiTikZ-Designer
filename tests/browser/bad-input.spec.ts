import { expect, saveFile, test } from "./app"

// Whatever someone imports: the app says what is wrong and works as before.

const resistor = {
	type: "path",
	id: "american resistor",
	points: [
		{ x: 0, y: 0 },
		{ x: 80, y: 0 },
	],
}
const broken: Record<string, string> = {
	"JSON that ends too early": '{"version": 2, "components": [',
	"JSON of another program": '{"name": "test", "dependencies": {}}',
	"an empty object": "{}",
	"an empty list": "[]",
	"components that aren't a list": '{"version": 2, "components": 5}',
	"components that are nothing": '{"version": 2, "components": [null, 1, "a", []]}',
	"a component without a type": '{"version": 2, "components": [{"id": "nmos"}]}',
	"a node without a position": saveFile({ type: "node", id: "nmos" }),
	"a position that isn't a number": saveFile({ type: "node", id: "nmos", position: { x: "a", y: null } }),
	"a huge position": saveFile({ type: "node", id: "nmos", position: { x: 1e300, y: 0 } }),
	"a huge size": saveFile({ type: "rect", position: { x: 0, y: 0 }, size: { x: 1e300, y: 1e300 } }),
	// the shape draws as many lines
	"a huge number of zigs": saveFile({ ...resistor, options: { "resistors/zigs": 1e9 } }),
	"a huge oscilloscope": saveFile({ ...resistor, id: "oscope", options: { "bipoles/oscope/width": 16383 } }),
	"a resistor without points": saveFile({ type: "path", id: "american resistor" }),
	"a resistor with one point": saveFile({ ...resistor, points: [{ x: 0, y: 0 }] }),
	"a resistor of length 0": saveFile({
		...resistor,
		points: [
			{ x: 0, y: 0 },
			{ x: 0, y: 0 },
		],
	}),
	"a wire with one point": saveFile({ type: "wire", points: [{ x: 0, y: 0 }], directions: [] }),
	"an empty group": saveFile({ type: "group", components: [] }),
	"an unknown component": saveFile({ type: "node", id: "from the future", position: { x: 0, y: 0 } }),
	"unknown options": saveFile({ ...resistor, options: { "a/b": 5, "": true }, label: 5 }),
	"a newer version": JSON.stringify({ version: 99, components: [resistor] }),
	"TikZ that ends too early": "\\begin{tikzpicture} \\draw (0,0) to[american resistor",
	"TikZ with too many brackets": "\\draw (0,0)) to[R]] (2,0}; \\node[nmos] at (1,1) {;",
	"TikZ with strange coordinates": "\\draw (a,b) to[R] (1e999,NaN); \\draw (0,0) to[R] (0,0);",
	"TikZ with huge numbers": "\\node[nmos] at (1e300,0) {}; \\draw (0,0) to[R, resistors/zigs=1000000000] (2,0);",
	"TikZ with a loop": "\\foreach \\x in {1,...,3} {\\draw (\\x,0) to[R] (\\x,2);}",
	"a macro that calls itself": "\\def\\a{\\a} \\draw (0,0) to[R] (2,0); \\a",
}

test("broken imports are reported and break nothing", async ({ app, page, errors }) => {
	test.setTimeout(90_000)
	const message = page.locator("#loadModal [role=alert]")
	await app.place("c", [2, 5], [4, 5])
	for (const [name, text] of Object.entries(broken)) {
		try {
			const before = (await app.components()).length
			await app.press("Control+Shift+O")
			await page.locator("#pasteTextArea").fill(text)
			await page.locator("#loadJSONButton").click()
			// either the dialog stays open after a message, or it closes and there can be a report
			await expect
				.poll(async () => (await message.isVisible()) || !(await page.locator("#loadModal").isVisible()))
				.toBe(true)
			const isRefused = await message.isVisible()
			const dialog = isRefused ? "#loadModal" : "#importReportModal"
			if (isRefused || (await app.hasReport())) await page.locator(`${dialog} [aria-label=Close]`).click()
			await app.dialogClosed(dialog)

			// what was there is still there, and the app can be used with whatever was imported
			const components = await app.components()
			expect(components[0]).toMatchObject({ id: "capacitor" })
			await app.state("exportCircuiTikZButton")
			await app.state("exportSVGButton")
			await app.press("Control+a")
			await app.press("Control+r")
			await app.press("Control+z")
			expect((await app.components()).length).toBe(components.length)
			expect(components.length).toBeGreaterThanOrEqual(before)
			// the app logs why a component couldn't be loaded, that isn't a crash
			expect(errors.filter((error) => !error.startsWith("Console: "))).toEqual([])
			errors.length = 0
		} catch (error) {
			throw new Error(`Import of ${name}: ${(error as Error).message}`, { cause: error })
		}
	}
	// all of it is loaded again
	const { length } = await app.components()
	await app.open()
	await expect.poll(async () => (await app.components()).length).toBe(length)
	errors.length = 0
})

test("an unknown component stays in the file", async ({ app, page }) => {
	const unknown = {
		type: "node",
		id: "from the future",
		position: { x: 100, y: -100 },
		options: { a: [1, { b: 2 }] },
	}
	await app.importText(saveFile(unknown))
	await expect(page.locator("#importReportDiagnostics")).toContainText("from the future")
	await page.locator("#importReportModal [aria-label=Close]").click()
	await app.dialogClosed("#importReportModal")
	await app.press("Control+a")
	await app.press("ArrowRight")
	expect(await app.components()).not.toEqual([unknown])
	await app.press("Control+z")
	expect(await app.components()).toEqual([unknown])
})

test("the text can be corrected after an import with mistakes", async ({ app, page }) => {
	await app.importText("\\node[notasymbol] at (3, 3) {};")
	await page.locator("#importReportRetry").click()
	await expect(page.locator("#importReportModal")).toBeHidden()
	await expect(page.locator("#pasteTextArea")).toHaveValue("\\node[notasymbol] at (3, 3) {};")
	await page.locator("#pasteTextArea").fill("\\node[nmos] at (3, 3) {};")
	await page.locator("#loadJSONButton").click()
	await expect(page.locator("#loadModal")).toBeHidden()
	expect((await app.components()).at(-1)).toMatchObject({ id: "nmos" })
})

test("importing replaces the circuit only if that is chosen", async ({ app, page }) => {
	await app.place("c", [2, 5], [4, 5])
	await app.importText("\\node[nmos] at (3, 3) {};")
	expect((await app.components()).map(({ id }) => id)).toEqual(["capacitor", "nmos"])
	await page.locator("#loadButton").click()
	await page.locator("#loadCheckRemove").check()
	await page.locator("#loadModal [aria-label=Close]").click()
	await app.dialogClosed("#loadModal")
	await app.importText("\\node[pmos] at (3, 3) {};")
	expect((await app.components()).map(({ id }) => id)).toEqual(["pmos"])
	await app.press("Control+z")
	expect((await app.components()).map(({ id }) => id)).toEqual(["capacitor", "nmos"])
})
