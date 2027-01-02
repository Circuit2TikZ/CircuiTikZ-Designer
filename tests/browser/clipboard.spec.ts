import { type App, expect, test } from "./app"

const CM = 96 / 2.54

/** Pastes something that another program has copied */
const pasteFromOutside = (app: App, data: Record<string, string>) =>
	app.page.evaluate((data) => {
		const clipboardData = new DataTransfer()
		for (const [type, text] of Object.entries(data)) clipboardData.setData(type, text)
		// Firefox ignores the data in the constructor of a ClipboardEvent
		const event = new Event("paste", { bubbles: true, cancelable: true })
		document.body.dispatchEvent(Object.assign(event, { clipboardData }))
	}, data)

/** The middle of a component with two points, in cm like in TikZ */
const middleOf = ({ points: [a, b] }: { points?: { x: number; y: number }[] }) => [
	(a.x + b.x) / 2 / CM,
	-(a.y + b.y) / 2 / CM,
]

test("copied components are CircuiTikZ code in other programs", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.setLabel("$R_µ$")
	await app.press("Control+c")
	// a text field is like another program
	await app.press("Control+Shift+O")
	const field = app.page.locator("#pasteTextArea")
	await field.focus()
	await app.press("Control+v")
	// for a picture that is already there
	await expect(field).toHaveValue(/^\\draw.*to\[american resistor.*R_µ.*;$/)
	// only the field has got it, the canvas is behind the dialog
	await app.press("Escape")
	await app.dialogClosed("#loadModal")
	expect(await app.components()).toHaveLength(1)
	await app.press("Control+v")
	await app.press("Enter")
	const [first, second] = await app.components()
	expect(second.label).toEqual(first.label)
})

test("pasted components follow the mouse until a click", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	const before = await app.save()
	await app.press("Control+c")

	// at once at the mouse, and then with it
	await app.move(6, 3)
	await app.press("Control+v")
	const shown = page.locator("#components > *")
	await expect(shown).toHaveCount(2)
	const mouse = await app.toScreen(6, 3)
	const box = await shown.last().boundingBox()
	expect(Math.hypot(box.x + box.width / 2 - mouse.x, box.y + box.height / 2 - mouse.y)).toBeLessThan(20)
	await app.move(7, 2, 3)
	await app.press("Control+r")
	await app.click(5, 2)
	await app.move(1, 1)
	const [original, copy] = await app.components()
	expect(middleOf(copy)).toEqual([expect.closeTo(5, 1), expect.closeTo(2, 1)])
	expect(copy.points[0].x).toBeCloseTo(copy.points[1].x)
	expect(original).toEqual(JSON.parse(before).components[0])
	await expect(app.panelTitle).toHaveText("Resistor (american)")

	// placed is one step
	await app.press("Control+z")
	expect(await app.save()).toBe(before)
	await app.press("Control+y")
	expect(await app.components()).toEqual([original, copy])
	await app.press("Control+z")

	// undo in between takes it back, too, and the others leave nothing behind
	const ends: (() => Promise<void>)[] = [
		() => app.press("Control+z"),
		() => app.press("Escape"),
		() => app.press("Delete"),
		async () => {
			await app.press("w")
			await app.press("Escape")
		},
	]
	for (const end of ends) {
		await app.press("Control+v")
		await app.move(3, 3)
		await end()
		await app.move(4, 3)
		expect(await app.save()).toBe(before)
	}

	// the second one replaces the first
	await app.press("Control+v")
	await app.press("Control+v")
	await expect(shown).toHaveCount(2)
	await app.press("Enter")
	expect(await app.components()).toHaveLength(2)
	await expect(page.locator("#canvas")).not.toHaveClass(/dragging|placing/)

	// Enter doesn't click the button of a dialog that was open before
	const defaults = await app.openDefaults()
	await defaults.locator("[aria-label=Close]").click()
	await app.dialogClosed("#globalDefaultsModal")
	await app.press("Control+v")
	await app.press("Enter")
	await expect(defaults).toBeHidden()
	expect(await app.components()).toHaveLength(3)
})

test("code and other things from outside are pasted", async ({ app }) => {
	await app.move(5, 4)
	await pasteFromOutside(app, { "text/plain": "\\draw (0,0) to[R] (2,0);" })
	await app.click(6, 4)
	const [resistor] = await app.components()
	expect(middleOf(resistor)).toEqual([expect.closeTo(6, 1), expect.closeTo(4, 1)])
	await app.press("Control+z")
	expect(await app.components()).toEqual([])

	const warning = app.page.getByRole("alert")
	await pasteFromOutside(app, { "text/plain": "Hello" })
	await expect(warning).toContainText("no components and no CircuiTikZ code")
	const newer = btoa('{"version": 99, "components": []}')
	await pasteFromOutside(app, { "text/html": `<pre data-circuitikz-designer="${newer}"></pre>` })
	await expect(warning).toContainText("newer version")
	expect(await app.components()).toEqual([])
})

test("nothing else can be changed while components are carried", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	await app.press("Control+c")
	const before = await app.save()
	await app.move(6, 3)
	await app.press("Control+v")

	const areas = ["#header", "#properties"].map((area) => page.locator(area))
	for (const area of areas) await expect(area).toHaveJSProperty("inert", true)
	// neither a click on them nor a shortcut does something, and nothing is placed
	for (const area of areas) {
		const { x, y, width, height } = await area.boundingBox()
		await page.mouse.click(x + width / 2, y + height / 2)
	}
	const save = await page.locator("#saveButton").boundingBox()
	await page.mouse.click(save.x + save.width / 2, save.y + save.height / 2)
	for (const key of ["Control+s", "Control+e", "Control+o", "Control+a", "Control+x", "q", "ArrowUp"]) {
		await app.press(key)
	}
	await expect(page.locator("[data-dialog-content]")).toHaveCount(0)
	await expect(app.library).toBeHidden()
	await expect(page.locator("#canvas")).toHaveClass(/dragging/)
	await expect(app.panelTitle).toHaveText("Capacitor")

	await app.press("Escape")
	for (const area of areas) await expect(area).toHaveJSProperty("inert", false)
	expect(await app.save()).toBe(before)
})

test("nothing is left of components that can't be pasted", async ({ app, page, errors }) => {
	await app.place("c", [2, 3], [4, 3])
	await app.press("Control+c")
	const before = await app.save()
	// Like values that are too large to draw: with real ones, it depends on the browser whether they fail or take forever.
	// It fails when the components are drawn and snap the first time.
	await page.evaluate(() => {
		const { prototype } = SVGGraphicsElement
		const { getScreenCTM } = prototype
		prototype.getScreenCTM = function () {
			if (document.querySelectorAll("#components > *").length > 1) {
				prototype.getScreenCTM = getScreenCTM
				throw new Error("too large")
			}
			return getScreenCTM.call(this)
		}
	})
	await app.press("Control+v")
	const warning = page.getByRole("alert")
	await expect(warning).toContainText("can't be pasted")
	await expect(page.locator("#header")).toHaveJSProperty("inert", false)
	await expect(page.locator("#canvas")).not.toHaveClass(/dragging|placing/)
	await expect(page.locator("#components > *")).toHaveCount(1)
	expect(await app.save()).toBe(before)
	expect(errors).toHaveLength(1)
	expect(errors[0]).toContain("Pasting failed")
	errors.length = 0

	// it goes on as usual
	await app.press("Control+v")
	await app.press("Enter")
	expect(await app.components()).toHaveLength(2)
	await app.press("Control+z")
	expect(await app.save()).toBe(before)
})

test("the buttons cut, copy and paste", async ({ app, page, context, browserName }) => {
	// the others have no such permission
	if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"])
	const button = (name: string) => app.selectionBar.getByRole("button", { name, exact: true })
	await expect(button("Cut")).toBeDisabled()
	await expect(button("Copy")).toBeDisabled()
	await app.place("r", [2, 5], [4, 5])
	const before = await app.save()

	// what the button has copied works with the shortcut, too
	await button("Copy").click()
	await app.move(6, 3)
	await app.press("Control+v")
	await expect(button("Copy")).toBeDisabled()
	await app.press("Enter")
	expect(await app.components()).toHaveLength(2)
	await app.press("Control+z")

	await app.press("Control+a")
	await button("Cut").click()
	await expect(page.locator("#components > *")).toHaveCount(0)
	// in WebKit, a click on a button of the browser would have to follow
	if (browserName !== "webkit") {
		await button("Paste").click()
		await expect(page.locator("#header")).toHaveJSProperty("inert", true)
		await app.click(3, 5)
		expect((await app.components())[0]).toMatchObject({ id: "american resistor" })
		await app.press("Control+z")
	}
	await app.press("Control+z")
	expect(await app.save()).toBe(before)
})

test("the buttons say so if the browser doesn't allow it, and nothing is lost", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await page.evaluate(() => {
		const refuse = () => Promise.reject(new DOMException("", "NotAllowedError"))
		Object.defineProperty(navigator, "clipboard", { value: { read: refuse, write: refuse } })
	})
	const warning = page.getByRole("alert")
	for (const [name, shortcut] of [
		["Cut", "+X"],
		["Copy", "+C"],
		["Paste", "+V"],
	]) {
		await app.selectionBar.getByRole("button", { name, exact: true }).click()
		await expect(warning).toContainText("didn't allow")
		await expect(warning).toContainText(shortcut)
		await warning.getByRole("button", { name: "Close" }).click()
	}
	expect(await app.components()).toHaveLength(1)
})
