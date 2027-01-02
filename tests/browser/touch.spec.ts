import { type CDPSession, devices, type Page } from "@playwright/test"
import { type App, expect, test } from "./app"

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Galaxy Tab S4"]
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch })

/** The position of a point of the drawing on the screen, in cm */
const toScreen = (app: App, x: number, y: number) =>
	app.page.locator("#canvas").evaluate(
		(canvas: SVGSVGElement, [x, y]) => {
			const { x: screenX, y: screenY } = new DOMPoint((x * 96) / 2.54, (-y * 96) / 2.54).matrixTransform(
				canvas.getScreenCTM()
			)
			return [screenX, screenY]
		},
		[x, y]
	)
const tap = async (app: App, x: number, y: number) => {
	const [screenX, screenY] = await toScreen(app, x, y)
	await app.page.touchscreen.tap(screenX, screenY)
}
/** A touch only goes on in the session that started it */
const sessions = new WeakMap<Page, CDPSession>()
/** Real touches, Playwright itself only knows a tap */
async function touch(
	app: App,
	type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
	...at: [number, number][]
) {
	let session = sessions.get(app.page)
	if (!session) sessions.set(app.page, (session = await app.page.context().newCDPSession(app.page)))
	const touchPoints = []
	for (const [id, [x, y]] of at.entries()) {
		const [screenX, screenY] = await toScreen(app, x, y)
		touchPoints.push({ x: screenX, y: screenY, id })
	}
	await session.send("Input.dispatchTouchEvent", { type, touchPoints })
}
/** Reads the saved circuit, the menu is folded on small screens */
const components = async (app: App) => {
	await app.page.locator("#saveButton").evaluate((button: HTMLElement) => button.click())
	const saved = JSON.parse(await app.page.locator("#exportedContent").inputValue())
	await app.page.locator("#exportModal [aria-label=Close]").tap()
	await expect(app.page.locator("#exportModal")).toBeHidden()
	return saved.components
}

test("a component is placed with a tap and dragged with a finger", async ({ app }) => {
	await app.pick("NMOS")
	await tap(app, 2, 2)
	expect(await components(app)).toMatchObject([{ id: "nmos" }])
	// unlike with the mouse, placing doesn't go on
	await tap(app, 3, 3)
	expect(await components(app)).toHaveLength(1)
	const [before] = await components(app)
	await touch(app, "touchStart", [2, 2])
	await touch(app, "touchMove", [2, 3])
	await touch(app, "touchMove", [2, 4])
	await touch(app, "touchEnd")
	const [after] = await components(app)
	expect(after.position.y).toBeLessThan(before.position.y - 50)
})

test("resistors and wires are placed with taps", async ({ app, page }) => {
	await app.pick("Resistor (american)")
	await tap(app, 1, 2)
	await tap(app, 3, 2)
	await page.locator("#modeDrawLine").evaluate((button: HTMLElement) => button.click())
	await tap(app, 1, 4)
	await tap(app, 3, 5)
	// the last point again ends it
	await tap(app, 3, 5)
	const [resistor, wire, ...others] = await components(app)
	expect(resistor).toMatchObject({ id: "american resistor", points: [{}, {}] })
	expect(wire.type).toBe("wire")
	expect(wire.points).toHaveLength(2)
	expect(others).toEqual([])
})

test("two fingers move the canvas, also during a drag", async ({ app }) => {
	await app.pick("NMOS")
	await tap(app, 2, 2)
	await touch(app, "touchStart", [2, 2])
	await touch(app, "touchMove", [2, 3])
	await touch(app, "touchStart", [2, 3], [3, 3])
	await touch(app, "touchMove", [2, 4], [3, 4])
	await touch(app, "touchEnd")
	// still usable
	await app.pick("PMOS")
	await tap(app, 1, 1)
	expect(await components(app)).toHaveLength(2)
	await expect(app.page.locator("#canvas .dragging")).toHaveCount(0)
})

test("a canceled touch leaves the app usable", async ({ app }) => {
	await app.pick("NMOS")
	await tap(app, 2, 2)
	await touch(app, "touchStart", [2, 2])
	await touch(app, "touchMove", [2, 3])
	// e.g. a call comes in
	await touch(app, "touchCancel")
	await app.pick("PMOS")
	await tap(app, 1, 1)
	expect(await components(app)).toHaveLength(2)
	await expect(app.page.locator("#canvas .dragging")).toHaveCount(0)
})

test("a tap erases only the component in front", async ({ app, page }) => {
	for (const title of ["NMOS", "PMOS"]) {
		await app.pick(title)
		await tap(app, 2, 2)
	}
	expect(await components(app)).toHaveLength(2)
	await page.locator("#modeEraser").evaluate((button: HTMLElement) => button.click())
	await tap(app, 2, 2)
	expect((await components(app)).map(({ id }) => id)).toEqual(["nmos"])
})

test.describe("on a phone", () => {
	const { viewport, userAgent, deviceScaleFactor } = devices["Pixel 7"]
	test.use({ viewport, screen: viewport, userAgent, deviceScaleFactor })

	test("a message says once that the app is made for larger screens", async ({ app, page }) => {
		const message = page.getByRole("dialog", { name: "Made for larger screens" })
		await message.getByRole("button", { name: "Continue anyway" }).tap()
		await expect(message).toBeHidden()
		// the app can be used
		await app.pick("NMOS")
		await tap(app, 2, 2)
		expect(await components(app)).toMatchObject([{ id: "nmos" }])
		await app.open()
		await expect(page.locator("#canvas .draggable")).toHaveCount(1)
		await expect(message).toBeHidden()
	})
})

test("a handle is caught with a finger beside it", async ({ app, page }) => {
	await app.pick("NMOS")
	await tap(app, 3, 3)
	await tap(app, 3, 3)
	const handle = page.locator('#marks > [data-handle="turn"]')
	const { x, y, width, height } = await handle.boundingBox()
	const [[left, top], [right]] = [await toScreen(app, 0, 0), await toScreen(app, 1, 0)]
	const toDrawing = (x: number, y: number): [number, number] => [
		(x - left) / (right - left),
		(top - y) / (right - left),
	]
	// 20 px from its middle
	const beside = toDrawing(x + width / 2 + 20, y + height / 2)
	await touch(app, "touchStart", beside)
	await touch(app, "touchMove", [4, 4])
	await touch(app, "touchMove", [5, 3])
	await touch(app, "touchEnd")
	const [{ rotation, position }] = await components(app)
	expect(rotation).toBeTruthy()
	expect(position).toMatchObject({ x: expect.closeTo((3 * 96) / 2.54, 0) })
})

test("without a mouse, pasted components are in the middle of the view", async ({ app, page }) => {
	await app.pick("NMOS")
	await tap(app, 1, 1)
	await app.press("Control+a")
	await app.press("Control+c")
	await app.press("Control+v")
	await app.press("Control+v")
	const [, first, second, ...others] = await components(app)
	expect(others).toEqual([])
	const middle = await page.locator("#canvas").evaluate((canvas: SVGSVGElement) => {
		const { x, y, width, height } = canvas.viewBox.baseVal
		return { x: x + width / 2, y: y + height / 2 }
	})
	// snapped to the grid, and the second one doesn't hide the first
	expect(Math.hypot(first.position.x - middle.x, first.position.y - middle.y)).toBeLessThan(30)
	expect(second.position.x).toBeGreaterThan(first.position.x + 10)
	// a tap places nothing more
	await tap(app, 3, 3)
	expect(await components(app)).toHaveLength(3)
})

test("components are copied and pasted with the buttons", async ({ app, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"])
	await app.pick("NMOS")
	await tap(app, 1, 1)
	// a new component isn't selected after a tap
	await tap(app, 1, 1)
	await app.selectionBar.getByRole("button", { name: "Copy", exact: true }).tap()
	await app.selectionBar.getByRole("button", { name: "Paste", exact: true }).tap()
	await expect(app.page.locator("#components > *")).toHaveCount(2)
	// placed at once, so the next tap does nothing with it
	await expect(app.page.locator("#header")).toHaveJSProperty("inert", false)
	const [first, second] = await components(app)
	expect(Math.hypot(second.position.x - first.position.x, second.position.y - first.position.y)).toBeGreaterThan(50)
})

test("taps at about the same place select the components below each other", async ({ app }) => {
	for (const [x, y] of [
		[3, 3],
		[3, 3.5],
	]) {
		await app.pick("NMOS")
		await tap(app, x, y)
	}
	await app.press("Escape")
	const selected = async () => Number(await app.number("Position y").inputValue())
	const found: number[] = []
	// a finger is never exactly where it was
	for (const offset of [0, 0.05, -0.05, 0.05]) {
		await tap(app, 2.6 + offset, 3.25 + offset)
		found.push(await selected())
	}
	expect(found[1]).not.toBe(found[0])
	expect([found[2], found[3]]).toEqual([found[0], found[1]])
})
