import { LIBRARY } from "../../src/generated/ctikz/library.ts"
import { type App, expect, saveFile, test } from "./app"

const cm = 96 / 2.54

// exporting the whole library blocks the app for several seconds on a slow computer
test.use({ actionTimeout: 30_000 })
test.describe.configure({ timeout: 90_000 })

/** "bodydiode" is saved as `bodydiode: true`, "tripoles/hemt/source arrow=-1" with the number */
function savedOption(name: string): [string, string | number | boolean] {
	const [key, value] = name.replace(/^circuitikz\//, "").split("=")
	if (value === undefined || value == "true" || value == "false") return [key, value != "false"]
	return [key, Number.isNaN(Number(value)) ? value : Number(value)]
}

/** All components of the library in one circuit, each with the options that `optionsOf` returns */
function everything(optionsOf: (component: (typeof LIBRARY)[number]) => string[] = () => []) {
	const components = LIBRARY.map((component, index) => {
		const position = { x: 3 * (index % 25) * cm, y: -3 * Math.floor(index / 25) * cm }
		const names = optionsOf(component)
		return {
			type: component.type,
			id: component.id,
			...(names.length > 0 && {
				options: Object.fromEntries(names.map(savedOption)),
			}),
			...(component.type == "node" ?
				{ position }
			:	{ points: [position, { x: position.x + 2 * cm, y: position.y }] }),
		}
	})
	return saveFile(...components)
}

/** Loads the circuit, and exports it as SVG and TikZ. The TikZ code has to give the same again. */
async function expectRoundTrip(app: App, circuit: string) {
	await app.importText(circuit)
	expect(await app.hasReport()).toBe(false)
	expect((await app.components()).map(({ id }) => id)).toEqual(LIBRARY.map(({ id }) => id))
	const drawnNothing = await app.page
		.locator("#canvas > g.draggable")
		.evaluateAll((all) => all.flatMap((g, index) => ((g as SVGGElement).getBBox().width ? [] : [index])))
	expect(drawnNothing.map((index) => LIBRARY[index].id)).toEqual([])
	expect(await app.exportSvg()).not.toMatch(/NaN|undefined|var\(/)
	const tikz = await app.exportTikz()
	expect(tikz).not.toMatch(/NaN|undefined/)
	await app.clear()
	await app.importText(tikz)
	expect(await app.hasReport()).toBe(false)
	expect(await app.exportTikz()).toBe(tikz)
	return tikz
}

test("every component is drawn, exported and imported again", async ({ app }) => {
	await expectRoundTrip(app, everything())
})

test("so is every component with all of its options", async ({ app }) => {
	const plain = everything()
	const circuit = everything(({ options, choices }) => [
		...options.map(({ name }) => name),
		...choices.map(({ options }) => options.at(-1).name),
	])
	expect(circuit).not.toBe(plain)
	const tikz = await expectRoundTrip(app, circuit)
	// they really arrive
	for (const option of ["bodydiode", "tr circle", "box only"]) expect(tikz).toContain(option)
})

test("the library has a button for every component, and its search finds them", async ({ app, page }) => {
	const titles = await page
		.locator(".libComponent")
		.evaluateAll((all) => all.map((button: HTMLElement) => button.title))
	expect(LIBRARY.filter(({ name }) => !titles.includes(name)).map(({ id }) => id)).toEqual([])

	const visible = page.locator(".libComponent:visible")
	const input = page.locator("#componentFilterInput")
	await app.press("q")
	await expect(input).toBeFocused()
	await input.fill("zzzzzz")
	await expect(visible).toHaveCount(0)
	// special characters are no mistakes
	for (const text of ["(", "[", "\\", "*", "+", "?"]) await input.fill(text)
	await input.fill("op amp")
	await expect(page.locator('.libComponent[title="NMOS"]')).toBeHidden()
	await page.locator('.libComponent[title="Operational amplifier"]').click()
	await page.locator("#leftOffcanvas").waitFor({ state: "hidden" })
	await app.click(5, 4)
	await app.press("Escape")
	expect(await app.components()).toMatchObject([{ type: "node", id: "op amp" }])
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
