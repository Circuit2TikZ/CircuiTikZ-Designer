import { type App, expect, saveFile, test } from "./app"

const cm = 96 / 2.54
const at = (x: number, y: number) => ({ x: x * cm, y: -y * cm })
const ground = (x: number, y: number) => ({ type: "node", id: "ground", position: at(x, y) })

/** One component of each kind, and a nested group */
const circuit = saveFile(
	{ type: "path", id: "american resistor", points: [at(2, 7), at(4, 7)], label: { value: "R_1" }, name: "R1" },
	{ type: "node", id: "nmos", position: at(6, 7), name: "M1" },
	{ type: "wire", points: [at(2, 5), at(4, 4)], directions: ["-|"], stroke: { width: "0.4pt" } },
	{ type: "rect", position: at(7, 4.5), size: { x: 2 * cm, y: cm }, text: { text: "text" } },
	{ type: "ellipse", position: at(2, 2), size: { x: 2 * cm, y: cm } },
	{ type: "polygon", points: [at(9, 4), at(11, 4), at(10, 5)] },
	{ type: "group", components: [ground(9, 7), { type: "group", components: [ground(10, 7), ground(11, 7)] }] },
	{ type: "future", id: "thing", position: at(6, 2) }
)

const undo = (app: App) => app.press("Control+z")
const redo = (app: App) => app.press("Control+y")
/** How many components are selected */
const selected = (app: App) =>
	app.page
		.locator("#canvas .selectionElement")
		.evaluateAll((all) => all.filter((element) => getComputedStyle(element).display != "none").length)

test("what is one undo step, and what is none", async ({ app, page }) => {
	// the circuit at the start is the first state
	await app.importText(saveFile(ground(2, 3), ground(6, 3)))
	await page.waitForTimeout(600)
	await app.open()
	await expect.poll(async () => (await app.components()).length).toBe(2)
	await app.resetView()
	const both = await app.state()
	await undo(app)
	expect(await app.state(), "the circuit at the start can't be undone").toBe(both)

	// a click or a drag that ends where it started is no step, and redo still works
	await app.drag([2, 2.9], [3, 5])
	const dragged = await app.state()
	await undo(app)
	await app.click(6, 2.9)
	await app.move(6, 2.9)
	await page.mouse.down()
	await app.move(8, 5, 3)
	await app.move(6, 2.9, 3)
	await page.mouse.up()
	expect(await app.state(), "the drag changed nothing").toBe(both)
	await redo(app)
	expect(await app.state(), "redo after a drag without a change").toBe(dragged)
	await undo(app)

	// another tool, or another browser tab, during a drag: what was done is one step
	const interruptions = {
		"Escape": () => app.press("Escape"),
		"another tool": () => app.press("w"),
		"another browser tab": () =>
			page.evaluate(() => {
				Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
				document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
			}),
	}
	for (const [name, interrupt] of Object.entries(interruptions)) {
		await app.click(4, 5)
		await app.move(2, 2.9)
		await page.mouse.down()
		await app.move(3, 5, 3)
		await interrupt()
		await page.mouse.up()
		await app.press("Escape")
		expect(await app.state(), `${name}: what was moved stays`).not.toBe(both)
		await undo(app)
		expect(await app.state(), `${name}: one step`).toBe(both)
	}

	// undo brings back the selection that was there after the step before
	await app.press("Control+a")
	await app.press("Control+r")
	await app.click(10, 7)
	expect(await selected(app)).toBe(0)
	await app.place("g", [10, 3])
	await undo(app)
	expect(await selected(app), "both were selected after they were rotated").toBe(2)
	await undo(app)
	expect(await app.state()).toBe(both)

	// behind the dialog of the global defaults
	const dialog = await app.openDefaults()
	await app.choose("Voltage style", "American", dialog)
	await app.choose("Document font size", "12pt", dialog)
	const voltages = app.list("Voltage style", dialog)
	await undo(app)
	await expect(dialog.getByRole("radio", { name: "10pt" })).toBeChecked()
	await expect(voltages).toContainText("American")
	await undo(app)
	await expect(voltages).toContainText("European (default)")
	await redo(app)
	await expect(voltages).toContainText("American")
	// a number is one step, no matter how many keys it needs
	const thickness = dialog.getByRole("spinbutton", { name: "Bipole line thickness" })
	const before = await thickness.inputValue()
	await app.fill(thickness, "3.25")
	await undo(app)
	await expect(thickness).toHaveValue(before)
})

/** Mulberry32, as in monkey.spec.ts */
function randomFrom(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

/** The IDs in a drawing count up */
const withoutIds = (svg: string) =>
	svg
		.replace(/node-drawing-\d+-|MJX-\d+-/g, "ID-")
		// the order of attributes, empty ones and line breaks mean nothing
		.replace(/<[^>]*>/g, (tag) => {
			const attributes = [...tag.matchAll(/[\w:-]+="[^"]+"/g)].map(([text]) => text).sort()
			return `${tag.match(/^<\/?[\w:-]*/)[0]} ${attributes.join(" ")}>`
		})
		.replace(/>\s+/g, ">\n")
const NUMBER = /-?\d+(\.\d+)?(e-?\d+)?/g
const withoutNumbers = (svg: string) => withoutIds(svg).replace(NUMBER, "0")
const numbersOf = (svg: string) => withoutIds(svg).match(NUMBER).map(Number)

// Each action is at most one step. UNDO_SEED=3 repeats one run, UNDO_RUNS=50 makes more.
const seeds =
	process.env.UNDO_SEED ?
		[Number(process.env.UNDO_SEED)]
	:	Array.from({ length: Number(process.env.UNDO_RUNS ?? 3) }, (_, index) => index + 1)
for (const seed of seeds) {
	test(`random steps are undone and redone, seed ${seed}`, async ({ app, page }) => {
		test.setTimeout(60_000)
		const random = randomFrom(seed)
		const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
		const point = (): [number, number] => [Math.round(random() * 48) / 4, Math.round(random() * 32) / 4]
		/** Where something is at the start */
		const target = () =>
			pick<[number, number]>([
				[3, 7],
				[5.7, 7],
				[3, 5],
				[7, 4.5],
				[2, 2],
				[10, 4],
				[8.9, 6.9],
			])
		const panelButton = async () => {
			const buttons = page.locator("#properties button:not(:disabled):visible")
			const count = await buttons.count()
			if (count > 0) await buttons.nth(Math.floor(random() * count)).click()
		}
		const panelField = async () => {
			const fields = page.locator("#properties :is(input[type=text], [role=slider]):not(:disabled):visible")
			const count = await fields.count()
			if (count == 0) return
			const field = fields.nth(Math.floor(random() * count))
			if ((await field.getAttribute("role")) == "slider") await field.press(pick(["Home", "End"]))
			else await app.fill(field, pick(["", "A", "x_1"]))
			await page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
		}
		const actions: [string, () => Promise<unknown>][] = [
			["select", () => app.click(...target())],
			["select", () => app.click(...target())],
			["box", () => app.drag([0.5, 8], point())],
			["drag", () => app.drag(target(), point())],
			["drag", () => app.drag(target(), point())],
			["place", () => app.place("g", point())],
			["button", panelButton],
			["button", panelButton],
			["field", panelField],
			["field", panelField],
			[
				"erase",
				async () => {
					await page.locator("#modeEraser").click()
					await app.drag(point(), point())
					await app.press("Escape")
				},
			],
			[
				"defaults",
				async () => {
					const dialog = await app.openDefaults()
					const choice = pick([
						"Document font size",
						"Voltage style",
						"Voltage direction convention",
						"Label orientation",
					])
					if (choice === "Document font size") {
						await dialog
							.getByRole("radio")
							.nth(pick([0, 1, 2]))
							.click()
					} else {
						await app.list(choice, dialog).click()
						await page
							.getByRole("option")
							.nth(pick([0, 1, 2]))
							.click()
					}
					await page.locator("#globalDefaultsModal [aria-label=Close]").click()
					await app.dialogClosed("#globalDefaultsModal")
				},
			],
			...["Control+a", "Control+x", "Control+r", "Shift+X", "Delete", "ArrowUp"].map(
				(key): [string, () => Promise<void>] => [key, () => app.press(key)]
			),
			[
				"paste",
				async () => {
					await app.press("Control+v")
					await app.press("Enter")
				},
			],
		]

		await app.importText(circuit)
		await app.hasReport()
		const report = page.locator("#importReportModal [aria-label=Close]")
		if (await report.isVisible()) await report.click()
		await app.dialogClosed("#importReportModal")
		await app.click(4, 2)
		await app.press("Control+a")
		await app.press("Control+c")
		const states = [await app.state()]
		const drawings = [await app.state("exportSVGButton")]
		const done: string[] = []
		for (let i = 0; i < 25; i++) {
			const [name, act] = pick(actions)
			done.push(name)
			await act()
			// "Delete" without a selection is the eraser
			await expect(page.locator("[data-dialog-content]")).toHaveCount(0)
			if ((await page.locator("#modeEraser[aria-pressed=true]").count()) > 0) await app.press("Escape")
			const state = await app.state()
			if (state != states.at(-1)) {
				states.push(state)
				drawings.push(await app.state("exportSVGButton"))
			}
		}
		const expectSameDrawing = async (before: string, step: string) => {
			const now = await app.state("exportSVGButton")
			expect(withoutNumbers(now), step).toBe(withoutNumbers(before))
			const expected = numbersOf(before)
			// positions can be rounded, as in the save file
			expect(
				numbersOf(now).filter((number, i) => Math.abs(number - expected[i]) > 0.01),
				step
			).toEqual([])
		}
		for (let i = states.length - 2; i >= 0; i--) {
			await undo(app)
			expect(await app.state(), `undo to step ${i} of ${done.join(", ")}`).toBe(states[i])
			await expectSameDrawing(drawings[i], `drawing of step ${i} of ${done.join(", ")}`)
		}
		for (let i = 1; i < states.length; i++) {
			await redo(app)
			expect(await app.state(), `redo to step ${i} of ${done.join(", ")}`).toBe(states[i])
		}
		await expectSameDrawing(drawings.at(-1), "drawing at the end")
	})
}
