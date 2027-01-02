import { type App, expect, test } from "./app"
import { countDrawn, expectNothingStuck, expectUsable } from "./usable"

// Random actions in a random order, to find combinations nobody thinks of. The same seed does the same again:
//   MONKEY_SEED=7 npx playwright test monkey       only this seed
//   MONKEY_RUNS=200 npx playwright test monkey     more seeds, to look for new bugs
// Each action is finished before the next one, interrupted ones are in interrupt.spec.ts.
const seeds =
	process.env.MONKEY_SEED ?
		[Number(process.env.MONKEY_SEED)]
	:	Array.from({ length: Number(process.env.MONKEY_RUNS ?? 4) }, (_, index) => index + 1)
const actionsPerRun = 40

/** Mulberry32, a small random number generator with a seed */
function randomFrom(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

for (const seed of seeds) {
	test(`seed ${seed}`, async ({ app, page }) => {
		test.setTimeout(60_000)
		const empty = await countDrawn(app)
		const random = randomFrom(seed)
		const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
		const point = (): [number, number] => [Math.round(random() * 36) / 4, Math.round(random() * 28) / 4]
		const keys = (...names: string[]) => names.map((name) => [name, () => app.press(name)] as const)

		const shape = async (title: string, points: number) => {
			await app.pick(title)
			for (let i = 0; i < points; i++) await app.click(...point())
			await app.press("Escape")
		}
		/** Uses anything in the properties panel */
		const panel = async () => {
			const controls = page.locator(
				":is(#properties, #overlays) :is(button, input, textarea, [role=slider], [role=option]):not(:disabled):not([type=color]):visible"
			)
			const count = await controls.count()
			if (count == 0) return
			const control = controls.nth(Math.floor(random() * count))
			const kind = await control.evaluate(
				(element) => element.getAttribute("role") ?? element.getAttribute("type") ?? element.tagName
			)
			if (kind == "text" || kind == "TEXTAREA")
				await control.fill(pick(["", "A", "x_1", "\\frac{1}{2}", "\\", "{", "R$", "ä%&"]))
			else if (kind == "number") await control.fill(pick(["", "0", "1", "2.5", "-3", "1000"]))
			else if (kind == "slider") await control.press(pick(["Home", "End", "ArrowRight"]))
			else await control.click()
		}
		const actions: (readonly [string, () => Promise<unknown>])[] = [
			["resistor", () => app.place("r", point(), point())],
			["half a resistor", () => app.place("r", point())],
			["transistor", () => app.place("n", point())],
			["two grounds", () => app.place("g", point(), point())],
			[
				"wire",
				async () => {
					await app.press("w")
					for (let i = 0; i < 3; i++) await app.click(...point())
					// Escape alone would cancel it
					await app.press("Enter")
					await app.press("Escape")
				},
			],
			["text", () => app.place("t", point(), point())],
			["rectangle", () => shape("Rectangle", 2)],
			["ellipse", () => shape("Ellipse", 2)],
			["polygon", () => shape("Polygon", 4)],
			["click", () => app.click(...point())],
			["drag", () => app.drag(point(), point())],
			["drag", () => app.drag(point(), point())],
			[
				"shift drag",
				async () => {
					await page.keyboard.down("Shift")
					await app.drag(point(), point())
					await page.keyboard.up("Shift")
				},
			],
			[
				"handle",
				async () => {
					const names = await page
						.locator("#marks > [data-handle]")
						.evaluateAll((handles: SVGElement[]) => handles.map((handle) => handle.dataset.handle))
					if (names.length > 0) await app.dragHandle(pick(names), random() * 4 - 2, random() * 4 - 2)
				},
			],
			[
				"erase",
				async () => {
					await page.locator("#modeEraser").click()
					await app.drag(point(), point())
					await app.press("Escape")
				},
			],
			[
				"layer",
				async () => {
					// an open list of choices can be in front of the tab
					if (await page.locator("#overlays > *").count()) await app.press("Escape")
					await page.getByRole("tab", { name: "Layers" }).click()
					const closed = page.locator("section[aria-label=Layers] [aria-expanded=false]")
					if (await closed.count()) await closed.first().click()
					const layers = page.locator("section[aria-label=Layers] button[aria-pressed]")
					const count = await layers.count()
					if (count > 0) await layers.nth(Math.floor(random() * count)).click()
				},
			],
			["panel", panel],
			["panel", panel],
			["panel", panel],
			[
				"group",
				() =>
					page
						.locator("#properties button", { hasText: /^\S+\s*(Group|Ungroup)$/ })
						.click({ timeout: 100 })
						.catch(() => {}),
			],
			// beside the canvas, so some of the next clicks are in it
			["library", () => page.locator("#addComponentButton").click()],
			["dark mode", () => page.locator("#themeButton").click()],
			["zoom", () => page.mouse.wheel(0, pick([-100, 100]))],
			...keys("Control+z", "Control+z", "Control+y", "Control+a", "Control+c", "Control+v", "Control+x"),
			...keys("Control+r", "Control+Shift+R", "Shift+X", "Shift+Y", "Delete", "Escape", "ArrowUp", "ArrowRight"),
			["export TikZ", () => app.exportTikz()],
			["export SVG", () => app.exportSvg()],
		]

		const done: string[] = []
		/** Around the canvas, nothing reacts while pasted components hang on the mouse */
		const usesInterface = new Set(
			"rectangle, ellipse, polygon, layer, panel, group, library, dark mode, export TikZ, export SVG".split(", ")
		)
		const endCarrying = async () => {
			if (!(await page.locator("#header").evaluate((header: HTMLElement) => header.inert))) return
			const key = pick(["Enter", "Escape"])
			done.push(key)
			await app.press(key)
		}
		try {
			for (let i = 0; i < actionsPerRun; i++) {
				const [name, act] = pick(actions)
				if (usesInterface.has(name)) await endCarrying()
				done.push(name)
				await act()
			}
			await endCarrying()
			await expectNothingStuck(app, empty)
			await expectUsable(app)
		} catch (error) {
			throw new Error(`After: ${done.join(", ")}\n${(error as Error).message}`, { cause: error })
		}
	})
}
