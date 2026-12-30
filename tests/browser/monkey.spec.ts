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
	test(`seed ${seed}`, async ({ app, page, errors }) => {
		test.setTimeout(60_000)
		const empty = await countDrawn(app)
		const random = randomFrom(seed)
		const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
		// not at the origin, see "a click on the empty canvas" in known-bugs.spec.ts
		const point = (): [number, number] => [1 + Math.round(random() * 32) / 4, 1 + Math.round(random() * 24) / 4]
		const keys = (...names: string[]) => names.map((name) => [name, () => app.press(name)] as const)

		const shape = async (title: string, points: number) => {
			await page.locator("#addComponentButton").click()
			await page.locator(`.libComponent[title="${title}"]`).click()
			await expect(page.locator("#leftOffcanvas")).toBeHidden()
			for (let i = 0; i < points; i++) await app.click(...point())
			await app.press("Escape")
		}
		/** Uses anything in the properties panel */
		const panel = async () => {
			const controls = page.locator(
				"#propertiesEntries :is(button, input:not(.btn-check), select, textarea, label.btn):not(:disabled):not([type=color]):visible"
			)
			const count = await controls.count()
			if (count == 0) return
			const control = controls.nth(Math.floor(random() * count))
			// Known bug, see "several components are brought to the foreground" in known-bugs.spec.ts
			if ((await control.innerText()) == "Foreground" && (await app.panelTitle.innerText()) == "Selection") return
			const kind = await control.evaluate((element) => element.getAttribute("type") ?? element.tagName)
			if (kind == "text" || kind == "TEXTAREA")
				await control.fill(pick(["", "A", "x_1", "\\frac{1}{2}", "\\", "{", "R$", "ä%&"]))
			else if (kind == "number") await control.fill(pick(["", "0", "1", "2.5", "-3", "1000"]))
			else if (kind == "range") await control.press(pick(["Home", "End", "ArrowRight"]))
			else await control.click()
		}
		/**
		 * Known bug, see "a component that was cut" in known-bugs.spec.ts: components that were cut or erased stay
		 * selected, and the panel can draw them again. Remove this with the fix.
		 */
		const reselect = () => app.press("Control+a")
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
			["rectangle", () => shape("Rectangle/Text", 2)],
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
				"erase",
				async () => {
					await page.locator("#modeEraser").click()
					await app.drag(point(), point())
					await app.press("Escape")
					await reselect()
				},
			],
			[
				"cut",
				async () => {
					await app.press("Control+x")
					await reselect()
				},
			],
			["panel", panel],
			["panel", panel],
			["panel", panel],
			[
				"group",
				() =>
					page
						.locator("#propertiesEntries button", { hasText: /^\s*(Group|Ungroup)$/ })
						.click({ timeout: 100 })
						.catch(() => {}),
			],
			["dark mode", () => page.locator("#darkModeSwitch").click()],
			["zoom", () => page.mouse.wheel(0, pick([-100, 100]))],
			...keys("Control+z", "Control+z", "Control+y", "Control+a", "Control+c", "Control+v"),
			...keys("Control+r", "Control+Shift+R", "Shift+X", "Shift+Y", "Delete", "Escape", "ArrowUp", "ArrowRight"),
			["export TikZ", () => app.exportTikz()],
			["export SVG", () => app.exportSvg()],
		]

		const done: string[] = []
		try {
			for (let i = 0; i < actionsPerRun; i++) {
				const [name, act] = pick(actions)
				done.push(name)
				await act()
			}
			await expectNothingStuck(app, empty)
			await expectUsable(app)
			// Known bug, see "nothing is selected after an SVG export" in known-bugs.spec.ts. Remove this with the fix.
			errors.splice(0, errors.length, ...errors.filter((error) => !error.includes("reading 'cx'")))
		} catch (error) {
			throw new Error(`After: ${done.join(", ")}\n${(error as Error).message}`, { cause: error })
		}
	})
}
