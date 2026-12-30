import { type App, expect, saveFile, test } from "./app"

const cm = 96 / 2.54
const node = (id: string, x: number, y: number) => ({ type: "node", id, position: { x: x * cm, y: -y * cm } })

/** Loads symbols whose anchor is their center, and shows them with the default view. They are selected afterwards. */
async function load(app: App, ...components: object[]) {
	await app.importText(saveFile(...components))
	await app.resetView()
}
/** The positions in cm */
const positions = async (app: App) =>
	(await app.components()).map(({ position }) => [position.x / cm, -position.y / cm].map((n) => Number(n.toFixed(2))))
const ids = async (app: App) => (await app.components()).map(({ id }) => id)

test("a dragged component snaps to the grid, with Shift it doesn't", async ({ app, page }) => {
	await load(app, node("circ", 3, 3))
	await app.drag([3, 3], [5.05, 4.04])
	expect(await positions(app)).toEqual([[5, 4]])

	await page.keyboard.down("Shift")
	await app.drag([5, 4], [6.1, 4.1])
	await page.keyboard.up("Shift")
	const [[x, y]] = await positions(app)
	expect(x).toBeCloseTo(6.1, 1)
	expect(y).toBeCloseTo(4.1, 1)
})

test("a dragged component snaps to the end of another one", async ({ app }) => {
	// not on the grid
	await load(app, node("ground", 3.1, 3.1), node("tlground", 6, 5))
	await app.click(8, 2)
	await expect(app.panelTitle).toHaveText("General settings")
	await app.drag([6, 4.9], [3.12, 2.97])
	const [first, second] = await positions(app)
	expect(first).toEqual([3.1, 3.1])
	expect(second).toEqual(first)
})

test("the selection box adds with Shift and removes with Ctrl", async ({ app, page }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 2), node("diamondpole", 6, 2))
	await app.click(8, 6)
	await expect(app.panelTitle).toHaveText("General settings")
	await app.drag([1.5, 3], [2.5, 1])
	await expect(app.panelTitle).toHaveText("Connected terminal")
	await page.keyboard.down("Shift")
	await app.drag([3.5, 3], [6.5, 1])
	await page.keyboard.up("Shift")
	await expect(app.panelTitle).toHaveText("Selection")
	await page.keyboard.down("Control")
	await app.drag([1.5, 3], [4.5, 1])
	await page.keyboard.up("Control")
	await expect(app.panelTitle).toHaveText("Diamond-square terminal")
	await app.press("Delete")
	expect(await ids(app)).toEqual(["circ", "ocirc"])
})

test("the whole selection moves with one of its components, as one undo step", async ({ app }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 2))
	await app.place("g", [8, 1])
	await app.press("Control+a")
	await app.drag([2, 2], [3, 4])
	expect((await positions(app)).slice(0, 2)).toEqual([
		[3, 4],
		[5, 4],
	])
	await app.press("Control+z")
	expect((await positions(app)).slice(0, 2)).toEqual([
		[2, 2],
		[4, 2],
	])
})

test("a held arrow key moves the selection as one undo step", async ({ app, page }) => {
	await load(app, node("circ", 2, 2))
	await app.place("g", [8, 1])
	await app.click(2, 2)
	const before = await app.save()
	await page.keyboard.down("ArrowRight")
	// repeats while it is held
	for (let i = 0; i < 5; i++) await page.keyboard.down("ArrowRight")
	await page.keyboard.up("ArrowRight")
	const [[x, y]] = await positions(app)
	expect(x).toBeGreaterThan(2.05)
	expect(y).toBe(2)
	await app.press("Control+z")
	expect(await app.save()).toBe(before)
})

test("components are aligned, also to a reference", async ({ app, page }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 3), node("diamondpole", 6, 5))
	const align = (icon: string) => page.locator("#propertiesEntries button", { hasText: icon })
	await align("align_vertical_center").click()
	const heights = (await positions(app)).map(([, y]) => y)
	expect(new Set(heights).size).toBe(1)
	expect(heights[0]).toBeCloseTo(3.5, 1)
	await app.press("Control+z")

	// a click on one of the selected components makes it the reference
	await app.press("Control+a")
	await app.click(6, 5)
	await align("align_vertical_center").click()
	expect((await positions(app)).map(([, y]) => y)).toEqual([5, 5, 5])
})

test("components are distributed", async ({ app, page }) => {
	await load(app, node("circ", 2, 2), node("circ", 3, 2), node("circ", 8, 2))
	await page.locator("#propertiesEntries button", { hasText: "horizontal_distribute" }).click()
	expect(await positions(app)).toEqual([
		[2, 2],
		[5, 2],
		[8, 2],
	])
})

test("the drawing order is changed", async ({ app }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 2), node("diamondpole", 6, 2))
	await app.click(8, 6)
	await app.click(2, 2)
	await app.button("Forward").click()
	expect(await ids(app)).toEqual(["ocirc", "circ", "diamondpole"])
	await app.button("Foreground").click()
	expect(await ids(app)).toEqual(["ocirc", "diamondpole", "circ"])
	await app.button("Backward").click()
	expect(await ids(app)).toEqual(["ocirc", "circ", "diamondpole"])
	await app.button("Background").click()
	expect(await ids(app)).toEqual(["circ", "ocirc", "diamondpole"])
})

test("the drawing order of several components is changed", async ({ app }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 2), node("diamondpole", 6, 2), node("odiamondpole", 8, 2))
	await app.click(9, 6)
	await app.drag([5, 3], [9, 1])
	await app.button("Backward").click()
	expect(await ids(app)).toEqual(["circ", "diamondpole", "odiamondpole", "ocirc"])
	await app.button("Background").click()
	expect(await ids(app)).toEqual(["diamondpole", "odiamondpole", "circ", "ocirc"])
	await app.button("Forward").click()
	expect(await ids(app)).toEqual(["circ", "diamondpole", "odiamondpole", "ocirc"])
	// "Foreground" is in known-bugs.spec.ts
})

test("a group is moved, rotated, saved and taken apart", async ({ app }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 2))
	await app.button("Group").click()
	await expect(app.panelTitle).toHaveText("Group")
	let [group, ...others] = await app.components()
	expect(others).toEqual([])
	expect(group.components).toHaveLength(2)

	await app.drag([2, 2], [3, 3])
	await app.press("Control+r")
	const tikz = await app.exportTikz()
	expect(tikz).toContain("(4, 4)")
	expect(tikz).toContain("(4, 2)")

	await app.button("Ungroup").click()
	expect(await ids(app)).toEqual(["circ", "ocirc"])
	await app.press("Control+z")
	expect((await app.components())[0].type).toBe("group")
})

test("a group in a group", async ({ app }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 2))
	await app.button("Group").click()
	await app.place("g", [6, 2])
	await app.press("Control+a")
	await app.button("Group").click()
	const saved = await app.save()
	await app.press("Control+c")
	await app.press("Control+v")
	expect(await app.components()).toHaveLength(2)
	await app.press("Delete")
	expect(await app.save()).toBe(saved)
	await app.press("Control+a")
	await app.button("Ungroup").click()
	expect((await app.components()).map(({ type }) => type)).toEqual(["group", "node"])
})

test("a component in a group still exports its TikZ library", async ({ app }) => {
	await app.importText("\\node[ellipse, draw] at (2, 2) {}; \\node[circ] at (4, 2) {};")
	await app.button("Group").click()
	expect(await app.exportTikz()).toContain("\\usetikzlibrary{shapes.geometric}")
})

test("the end of a resistor is dragged", async ({ app }) => {
	await app.place("r", [2, 3], [4, 3])
	await app.drag([4, 3], [4, 5])
	expect(await app.exportTikz()).toContain("(2, 3) to[american resistor] (4, 5)")
})

test("a point of a wire is dragged", async ({ app }) => {
	await app.importText("\\draw (2, 2) -- (4, 3) -- (6, 2);")
	await app.resetView()
	await app.drag([4, 3], [4, 5])
	expect(await app.exportTikz()).toMatch(/\(2, 2\).*\(4, 5\).*\(6, 2\)/)
})

test("a wire segment is straight with Ctrl", async ({ app, page }) => {
	await app.press("w")
	await app.click(2, 2)
	await page.keyboard.down("Control")
	await app.click(4, 3)
	await page.keyboard.up("Control")
	await app.press("Enter")
	await app.press("Escape")
	expect(await app.exportTikz()).toContain("(2, 2) -- (4, 3)")
})

test("a wire ends with a click on the same point", async ({ app }) => {
	await app.press("w")
	await app.click(2, 2)
	await app.click(4, 2)
	await app.click(4, 2)
	await app.press("Escape")
	const components = await app.components()
	expect(components).toHaveLength(1)
	expect(components[0].points).toHaveLength(2)
})

test("a rectangle is resized, with Ctrl to a square", async ({ app, page }) => {
	const size = async () => {
		const { x, y } = (await app.components())[0].size as { x: number; y: number }
		return [x / cm, y / cm]
	}
	await app.importText(
		saveFile({
			type: "rect",
			position: { x: 3 * cm, y: -3 * cm },
			size: { x: 2 * cm, y: 2 * cm },
			stroke: { width: "0.4pt" },
		})
	)
	await app.resetView()
	await app.drag([4, 4], [6, 5])
	let [width, height] = await size()
	expect(width).toBeCloseTo(4, 1)
	expect(height).toBeCloseTo(3, 1)
	await page.keyboard.down("Control")
	await app.drag([6, 5], [7, 5])
	await page.keyboard.up("Control")
	;[width, height] = await size()
	expect(width).toBeCloseTo(height, 1)
})

test("the eraser removes what it touches, as one undo step", async ({ app, page }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 2), node("diamondpole", 6, 5))
	await app.place("g", [8, 1])
	const before = await app.save()
	await page.locator("#modeEraser").click()
	await app.move(1, 2)
	await page.mouse.down()
	await app.move(5, 2, 20)
	await page.mouse.up()
	expect(await ids(app)).toEqual(["diamondpole", "ground"])
	await app.press("Escape")
	await app.press("Control+z")
	expect(await app.save()).toBe(before)
})

test("components are rotated by 45° and flipped with the buttons", async ({ app }) => {
	await app.place("n", [4, 4])
	await app.button("Rotate 45° CCW").click()
	expect((await app.components())[0].rotation).toBe(45)
	await app.button("Rotate 45° CW").click()
	expect((await app.components())[0].rotation).toBeUndefined()
	await app.button("Flip horizontally").click()
	const flipped = await app.exportTikz()
	expect(flipped).toMatch(/xscale=-1|yscale=-1/)
	await app.button("Flip horizontally").click()
	expect(await app.exportTikz()).not.toMatch(/scale=-1/)
})

test("a component is rotated and flipped while it is placed", async ({ app }) => {
	await app.press("n")
	await app.move(4, 4)
	await app.press("Control+r")
	await app.click(4, 4)
	await app.press("Escape")
	expect(await app.components()).toMatchObject([{ id: "nmos", rotation: -90 }])
})
