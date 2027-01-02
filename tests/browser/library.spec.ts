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
		.locator("#components > g.draggable")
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

test("the library is searched, used and closed", async ({ app, page }) => {
	const { library, search } = app
	const hits = library.getByRole("option")
	const ids = async () => (await app.components()).map(({ id, type }) => id ?? type)
	await app.press("q")
	await expect(search).toBeFocused()

	// without the mouse. It stays open beside the canvas, and the next keys are shortcuts again.
	await search.fill("nmos body")
	await search.press("ArrowDown")
	await expect(hits.nth(1)).toHaveAttribute("aria-selected", "true")
	await search.press("Enter")
	await app.click(2, 3)
	await app.press("Escape")
	expect(await app.components()).toMatchObject([{ id: "nmosd", options: { bodydiode: true } }])
	await app.place("g", [4, 3])
	expect(await ids()).toEqual(["nmosd", "ground"])
	await expect(library).toBeVisible()

	// the next search starts again, and has what was used at the top
	await app.press("q")
	await expect(search).toHaveValue("")
	const recent = library.getByRole("region", { name: "Recently used" })
	await expect(recent.getByRole("button")).toHaveText(["Ground", "NMOS (depletion)"])
	await search.fill("zzzzzz")
	await expect(hits).toHaveCount(0)
	await expect(library).toContainText("Nothing is called")
	await search.press("Escape")

	// Enter finishes a wire, and doesn't press the button of the library again
	await library.getByRole("button", { name: "Wire", exact: true }).click()
	await app.click(1, 1)
	await app.click(3, 1)
	await app.press("Enter")
	await app.press("Escape")
	expect(await ids()).toEqual(["nmosd", "ground", "wire"])
	await library.getByRole("button", { name: /^Tubes/ }).click()
	await expect(library.getByRole("button", { name: "Triode" })).toBeVisible()

	// over the canvas in a small window: it closes as soon as something is placed, or with a click beside it
	await page.setViewportSize({ width: 900, height: 700 })
	await expect(library).toBeHidden()
	await app.pick("Triode")
	await app.press("Escape")
	await app.press("q")
	await expect(library).toBeVisible()
	await page.mouse.click(500, 600)
	await expect(library).toBeHidden()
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
