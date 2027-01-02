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

test("components are dragged: to the grid, to other components, and freely with Shift", async ({ app, page }) => {
	// a dragged component snaps to the grid
	{
		await load(app, node("circ", 3, 3))
		await app.drag([3, 3], [5.05, 4.04])
		expect(await positions(app)).toEqual([[5, 4]])

		await page.keyboard.down("Shift")
		await app.drag([5, 4], [6.1, 4.1])
		await page.keyboard.up("Shift")
		const [[x, y]] = await positions(app)
		expect(x).toBeCloseTo(6.1, 1)
		expect(y).toBeCloseTo(4.1, 1)
	}
	await app.clear()

	// a dragged component snaps to the end
	{
		// not on the grid
		await load(app, node("ground", 3.1, 3.1), node("tlground", 6, 5))
		await app.click(8, 2)
		await expect(app.panelTitle).toHaveText("Nothing selected")
		await app.drag([6, 4.9], [3.12, 2.97])
		const [first, second] = await positions(app)
		expect(first).toEqual([3.1, 3.1])
		expect(second).toEqual(first)
	}
})

test("a selection is made with a box and moved with the mouse and the arrow keys, each as one undo step", async ({
	app,
	page,
}) => {
	// the selection box adds
	{
		await load(app, node("circ", 2, 2), node("ocirc", 4, 2), node("diamondpole", 6, 2))
		await app.click(8, 6)
		await expect(app.panelTitle).toHaveText("Nothing selected")
		await app.drag([1.5, 3], [2.5, 1])
		await expect(app.panelTitle).toHaveText("Connected terminal")
		await page.keyboard.down("Shift")
		await app.drag([3.5, 3], [6.5, 1])
		await page.keyboard.up("Shift")
		await expect(app.panelTitle).toHaveText("3 components")
		await page.keyboard.down("Control")
		await app.drag([1.5, 3], [4.5, 1])
		await page.keyboard.up("Control")
		await expect(app.panelTitle).toHaveText("Diamond-square terminal")
		await app.press("Delete")
		expect(await ids(app)).toEqual(["circ", "ocirc"])
	}
	await app.clear()

	// the whole selection moves
	{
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
	}
	await app.clear()

	// a held arrow key
	{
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
	}
})

test("components are aligned and distributed", async ({ app, page }) => {
	// components are aligned, also
	{
		await load(app, node("circ", 2, 2), node("ocirc", 4, 3), node("diamondpole", 6, 5))
		await app.button("Align centers vertically").click()
		const heights = (await positions(app)).map(([, y]) => y)
		expect(new Set(heights).size).toBe(1)
		expect(heights[0]).toBeCloseTo(3.5, 1)
		await app.press("Control+z")

		// a click on one of the selected components makes it the reference
		await app.press("Control+a")
		await app.click(6, 5)
		await app.button("Align centers vertically").click()
		expect((await positions(app)).map(([, y]) => y)).toEqual([5, 5, 5])
	}
	await app.clear()

	// components are distributed
	{
		await load(app, node("circ", 2, 2), node("circ", 3, 2), node("circ", 8, 2))
		await app.button("Same distance of the centers, horizontally").click()
		expect(await positions(app)).toEqual([
			[2, 2],
			[5, 2],
			[8, 2],
		])
	}
})

test("the drawing order of one and of several components is changed", async ({ app }) => {
	// the drawing order is changed
	{
		await load(app, node("circ", 2, 2), node("ocirc", 4, 2), node("diamondpole", 6, 2))
		await app.click(8, 6)
		await app.click(2, 2)
		await app.tab("Layers")
		await app.button("One step forward").click()
		expect(await ids(app)).toEqual(["ocirc", "circ", "diamondpole"])
		await app.button("To the front").click()
		expect(await ids(app)).toEqual(["ocirc", "diamondpole", "circ"])
		await app.button("One step backward").click()
		expect(await ids(app)).toEqual(["ocirc", "circ", "diamondpole"])
		await app.button("To the back").click()
		expect(await ids(app)).toEqual(["circ", "ocirc", "diamondpole"])
	}
	await app.clear()

	// the drawing order of several
	{
		await load(app, node("circ", 2, 2), node("ocirc", 4, 2), node("diamondpole", 6, 2), node("odiamondpole", 8, 2))
		await app.click(9, 6)
		await app.drag([5, 3], [9, 1])
		await app.button("One step backward").click()
		expect(await ids(app)).toEqual(["circ", "diamondpole", "odiamondpole", "ocirc"])
		await app.button("To the back").click()
		expect(await ids(app)).toEqual(["diamondpole", "odiamondpole", "circ", "ocirc"])
		await app.button("One step forward").click()
		expect(await ids(app)).toEqual(["circ", "diamondpole", "odiamondpole", "ocirc"])
		await app.button("To the front").click()
		expect(await ids(app)).toEqual(["circ", "ocirc", "diamondpole", "odiamondpole"])
		// three of four
		await app.drag([1, 3], [7, 1])
		await app.button("To the front").click()
		expect(await ids(app)).toEqual(["odiamondpole", "circ", "ocirc", "diamondpole"])
		// drawn in the same order
		const x = await app.page
			.locator("#components > g.draggable")
			.evaluateAll((all) => all.map((g) => g.getBoundingClientRect().x))
		expect(x.map((value) => x.filter((other) => other < value).length)).toEqual([3, 0, 1, 2])
	}
})

test("groups are moved, rotated, nested, exported and taken apart", async ({ app }) => {
	// a group is moved
	{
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
	}
	await app.clear()

	// a group in a group
	{
		await load(app, node("circ", 2, 2), node("ocirc", 4, 2))
		await app.button("Group").click()
		await app.place("g", [6, 2])
		await app.press("Control+a")
		await app.button("Group").click()
		const saved = await app.save()
		await app.press("Control+c")
		await app.press("Control+v")
		await app.press("Enter")
		expect(await app.components()).toHaveLength(2)
		await app.press("Delete")
		expect(await app.save()).toBe(saved)
		await app.press("Control+a")
		await app.button("Ungroup").click()
		expect((await app.components()).map(({ type }) => type)).toEqual(["group", "node"])

		// several at once
		await app.press("Escape")
		await app.resetView()
		await app.place("g", [8, 2])
		await app.press("Control+a")
		await app.button("Group").click()
		await app.place("g", [9, 2])
		await app.place("g", [10, 2])
		await app.drag([8.5, 3], [10.5, 1])
		await app.button("Group").click()
		await app.press("Control+a")
		await app.button("Ungroup").click()
		expect((await app.components()).map(({ type }) => type)).toEqual(["group", "node", "node", "node", "node"])
	}
	await app.clear()

	// a component in a group still
	{
		await app.importText("\\node[ellipse, draw] at (2, 2) {}; \\node[circ] at (4, 2) {};")
		await app.button("Group").click()
		expect(await app.exportTikz()).toContain("\\usetikzlibrary{shapes.geometric}")
	}
})

test("one component is turned with its handle, in steps or freely", async ({ app, page }) => {
	const rotation = async () => (await app.components())[0].rotation ?? 0
	await app.place("n", [4, 4])
	// to the left of the component
	await app.dragHandle("turn", -3, -1.4)
	expect(await rotation()).toBe(90)
	await expect(app.number("Rotation")).toHaveValue("90")
	await page.keyboard.down("Shift")
	await app.dragHandle("turn", 0.3, 0.4)
	await page.keyboard.up("Shift")
	expect(((await rotation()) as number) % 15).not.toBe(0)
	// one step for each drag
	await app.press("Control+z")
	expect(await rotation()).toBe(90)
	await app.press("Control+z")
	expect(await rotation()).toBe(0)

	// a path component turns around its middle
	await app.place("r", [2, 2], [4, 2])
	await app.dragHandle("turn", 3, -0.85)
	expect(await app.exportTikz()).toContain("(3, 3) to[american resistor] (3, 1)")

	// several components turn around their common middle, grouped or not
	await app.clear()
	await app.place("n", [2, 4])
	await app.place("n", [6, 4])
	await app.press("Control+a")
	const places = async () => {
		const components = (await app.exportTikz()).matchAll(/\\node\[(.*?)\].*?at \((.*?)\)/g)
		return Array.from(components, ([, options, at]) => `${options} at ${at}`).sort()
	}
	const before = await places()
	// from above the middle to the left. The middle is the one of their box, which also has the gates.
	await app.dragHandle("turn", -3, -1.4)
	const turned = ["nmos, rotate=90 at 3.506, 2.494", "nmos, rotate=90 at 3.506, 6.494"]
	expect(await places()).toEqual(turned)
	await app.press("Control+z")
	expect(await places()).toEqual(before)
	await app.press("Control+a")
	await app.button("Group").click()
	await app.dragHandle("turn", -3, -1.4)
	expect(JSON.stringify(await app.components())).toContain('"rotation":90')

	// a wire can't be turned by 45°
	await app.clear()
	await app.importText("\\draw (2, 4) -| (5, 6);")
	await expect(app.button("Rotate 45° clockwise")).toBeDisabled()
	await expect(app.button("Rotate 90° clockwise")).toBeEnabled()
})

test("the middle stays while components are turned, and the angle is shown", async ({ app, page }) => {
	// the middle of the box of a triangle moves when it is turned
	const triangle = {
		type: "polygon",
		points: [
			{ x: 80, y: -200 },
			{ x: 240, y: -200 },
			{ x: 80, y: -120 },
		],
	}
	const circuits = [
		[triangle],
		[triangle, { type: "node", id: "nmos", position: { x: 300, y: -160 } }],
		[{ type: "group", components: [triangle, { type: "node", id: "nmos", position: { x: 300, y: -160 } }] }],
	]
	const line = page.locator("#marks > line.pointerNone")
	const middle = async () => {
		// several components are measured for the next picture
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
		return Promise.all(["x1", "y1"].map(async (name) => Number(await line.getAttribute(name))))
	}
	const isAt = ([x, y]: number[]) => [expect.closeTo(x, 1), expect.closeTo(y, 1)]
	const text = page.locator("#marks > .turnAngle")
	for (const components of circuits) {
		await app.importText(saveFile(...components))
		await app.dialogClosed("#loadModal")
		await app.resetView()
		const before = await app.components()
		const start = await middle()
		const { x, y, width, height } = await app.handle("turn").boundingBox()
		const [fromX, fromY] = [x + width / 2, y + height / 2]
		await expect(text).toHaveCount(0)
		await page.mouse.move(fromX, fromY)
		await page.mouse.down()
		for (const distance of [40, 90, 160]) {
			await page.mouse.move(fromX + distance, fromY + distance / 3)
			expect(await middle()).toEqual(isAt(start))
			await expect(text).toHaveText(/^-\d+°$/)
		}
		await page.mouse.up()
		await expect(text).toHaveCount(0)
		expect(await app.components()).not.toEqual(before)
		// also afterwards, and when they are moved
		expect(await middle()).toEqual(isAt(start))
		await app.press("ArrowRight")
		const [movedX, movedY] = await middle()
		expect(movedX).toBeGreaterThan(start[0])
		expect(movedX).toBeLessThan(start[0] + 2)
		expect(movedY).toBeCloseTo(start[1], 1)
		await app.clear()
	}
})

test("labels, voltages and currents are dragged", async ({ app }) => {
	await app.importText("\\draw (2, 4) to[european resistor, l=$R$, v=$U$, i=$I$] (6, 4);")
	await app.resetView()
	await app.tab("Annotations")
	const start = await app.save()

	await app.dragHandle("label", 0, 0.5)
	await app.dragHandle("voltage", 0, -0.4)
	await app.dragHandle("voltage bump", 0, -0.4)
	await app.dragHandle("voltage start", 0.5, 0)
	await app.dragHandle("current", 0.3, 0)
	const [{ label, voltage, current }] = (await app.components()) as any[]
	expect(parseFloat(label.distance)).toBeCloseTo(0.62, 1)
	expect(voltage.shift).toBeGreaterThan(0)
	expect(voltage.bump).toBeGreaterThan(1)
	expect(voltage.dist).toBeGreaterThan(0.5)
	expect(current.dist).toBeGreaterThan(0.5)
	// the fields show the same
	await expect(app.number("Gap")).toHaveValue(String(parseFloat(label.distance)))
	await expect(app.number("Bump")).toHaveValue(String(voltage.bump))

	for (let i = 0; i < 5; i++) await app.press("Control+z")
	expect(await app.save()).toBe(start)
	await app.clear()

	// beside a node, the label also changes its direction
	await app.importText("\\node[npn] (Q) at (4, 4) {} node[anchor=south] at (Q.north) {$Q$};")
	await app.resetView()
	await app.dragHandle("label", 1.5, -1)
	expect((await app.components())[0].label).not.toMatchObject({ position: "north" })
})

test("the shape is changed with the handles", async ({ app, page }) => {
	// the end of a resistor
	{
		await app.place("r", [2, 3], [4, 3])
		await app.drag([4, 3], [4, 5])
		expect(await app.exportTikz()).toContain("(2, 3) to[american resistor] (4, 5)")
	}
	await app.clear()

	// a point of a wire
	{
		await app.importText("\\draw (2, 2) -- (4, 3) -- (6, 2);")
		await app.resetView()
		await app.drag([4, 3], [4, 5])
		expect(await app.exportTikz()).toMatch(/\(2, 2\).*\(4, 5\).*\(6, 2\)/)
	}
	await app.clear()

	// a rectangle is resized
	{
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
	}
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

test("the buttons over the canvas are only enabled if they do something", async ({ app, page }) => {
	const button = (name: string) => app.selectionBar.getByRole("button", { name })
	await expect(button("Delete")).toBeDisabled()
	await expect(button("Flip vertically")).toBeDisabled()
	// something that is being placed can be turned, but not deleted
	await app.press("g")
	await expect(button("Flip vertically")).toBeEnabled()
	await expect(button("Delete")).toBeDisabled()
	await app.click(4, 4)
	await app.press("Escape")
	await button("Delete").click()
	expect(await app.components()).toEqual([])
	await expect(button("Delete")).toBeDisabled()

	// the whole drawing is below the toolbar
	await app.importText("\\node[ground] at (4, 4) {}; \\node[ground] at (4, 14) {};")
	await page.locator("#fitViewButton").click()
	const { y, height } = await app.selectionBar.boundingBox()
	const top = await page
		.locator("#canvas")
		.evaluate(
			(canvas: SVGSVGElement) => new DOMPoint(0, (-14 * 96) / 2.54).matrixTransform(canvas.getScreenCTM()).y
		)
	expect(top).toBeGreaterThan(y + height)
})

test("components are rotated and flipped, also while they are placed", async ({ app }) => {
	// components are rotated and flipped, also
	{
		// components are rotated by 45
		{
			await app.place("n", [4, 4])
			await app.button("Rotate 45° counterclockwise").click()
			expect((await app.components())[0].rotation).toBe(45)
			await app.button("Rotate 45° clockwise").click()
			expect((await app.components())[0].rotation).toBeUndefined()
			await app.selectionBar.getByRole("button", { name: "Flip horizontally" }).click()
			const flipped = await app.exportTikz()
			expect(flipped).toMatch(/xscale=-1|yscale=-1/)
			await app.selectionBar.getByRole("button", { name: "Flip horizontally" }).click()
			expect(await app.exportTikz()).not.toMatch(/scale=-1/)
		}
		await app.clear()

		// while it is placed
		{
			await app.press("n")
			await app.move(4, 4)
			await app.press("Control+r")
			await app.click(4, 4)
			await app.press("Escape")
			expect(await app.components()).toMatchObject([{ id: "nmos", rotation: -90 }])
		}
	}
	await app.clear()

	// a wire is flipped
	{
		await app.importText("\\draw (1, 1) -- (3, 2);")
		await app.press("Shift+X")
		expect(await app.exportTikz()).toContain("(1, 2) -- (3, 1)")
	}
})

test("a click with the eraser removes one component", async ({ app, page }) => {
	await load(app, node("circ", 2, 2), node("ocirc", 4, 2))
	const before = await app.save()
	await page.locator("#modeEraser").click()
	await app.click(6, 5)
	expect(await app.save()).toBe(before)
	await app.click(2, 2)
	expect(await ids(app)).toEqual(["ocirc"])
	await app.press("Control+z")
	expect(await app.save()).toBe(before)
	// still erases after undo, instead of selecting it
	await app.click(4, 2)
	expect(await ids(app)).toEqual(["circ"])
	await app.press("Control+z")
	await app.press("Escape")
	await app.drag([4, 2], [4, 4])
	expect((await app.components())[1].position.y).toBeLessThan(-140)
})

test("erased components come back with undo if Escape was pressed while erasing", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.place("c", [2, 3], [4, 3])
	const before = await app.save()
	await page.locator("#modeEraser").click()
	await app.move(3, 2)
	await page.mouse.down()
	await app.move(3, 3.5, 5)
	await app.press("Escape")
	await page.mouse.up()
	expect(await app.components()).toHaveLength(1)
	await app.press("Control+z")
	expect(await app.save()).toBe(before)
})

test("the layers select, order and open groups", async ({ app, page }) => {
	const layers = page.getByRole("region", { name: "Layers" })
	const layer = (name: string) => layers.locator("li > div", { hasText: name })
	const typesInFile = async () =>
		(await app.components()).map(({ type, components }) =>
			[type, ...(components ?? []).map(({ id }) => id)].join(" ")
		)
	await app.importText(
		saveFile(
			{ type: "rect", position: { x: 2 * cm, y: -2 * cm }, size: { x: cm, y: cm }, stroke: { width: "0.4pt" } },
			{
				type: "group",
				components: [
					{ type: "node", id: "npn", position: { x: 5 * cm, y: -5 * cm } },
					{ type: "node", id: "ground", position: { x: 8 * cm, y: -5 * cm } },
				],
			},
			{ type: "ellipse", position: { x: 2 * cm, y: -5 * cm }, size: { x: cm, y: cm }, stroke: { width: "0.4pt" } }
		)
	)
	await app.resetView()
	await app.tab("Layers")
	await expect(layers.locator("button[aria-pressed]")).toHaveCount(3)

	// dragged to the back, and back with one step
	await layer("Ellipse").dragTo(layer("Rectangle"), { targetPosition: { x: 60, y: 30 } })
	expect(await typesInFile()).toEqual(["ellipse", "rect", "group npn ground"])
	await app.press("Control+z")
	expect(await typesInFile()).toEqual(["rect", "group npn ground", "ellipse"])

	// the list shows what a selection box would change
	await layer("Rectangle").locator("button[aria-pressed]").click()
	await app.move(0.5, 6.5)
	await page.mouse.down()
	await app.move(3.5, 3.5, 4)
	await expect(layer("Ellipse")).toHaveClass(/bg-planned/)
	await expect(layer("Rectangle")).toHaveClass(/inset-ring-planned/)
	await expect(layer("Group")).not.toHaveClass(/planned/)
	await page.mouse.up()
	await expect(layer("Ellipse")).toHaveClass(/bg-primary/)
	await expect(layers.locator(".bg-planned, .inset-ring-planned")).toHaveCount(0)

	// a member is selected on its own, the list stays open
	await layers.getByRole("button", { name: "Members of the group" }).click()
	await layer("NPN").locator("button[aria-pressed]").click()
	await expect(app.panelTitle).toHaveText("NPN")
	await expect(layers).toBeVisible()
	await layer("NPN").getByRole("button", { name: "Move forward" }).click()
	expect(await typesInFile()).toEqual(["rect", "group ground npn", "ellipse"])

	// on the canvas, a drag moves only the selected member, and a click selects the whole group again
	await app.drag([4.7, 5], [4.7, 7])
	const [, { components }] = await app.components()
	expect(components.map(({ position }) => Math.round(-position.y / cm))).toEqual([5, 7])
	await app.click(4.7, 7)
	await expect(app.panelTitle).toHaveText("Group")

	// a group doesn't stay without members
	for (const name of ["NPN", "Ground"]) {
		await layer(name).locator("button[aria-pressed]").first().click()
		await app.press("Delete")
	}
	expect(await typesInFile()).toEqual(["rect", "ellipse"])
})

test("the component of the layer with the mouse is marked on the canvas", async ({ app, page }) => {
	const layers = page.getByRole("region", { name: "Layers" })
	const layer = (name: string) => layers.locator("li > div", { hasText: name })
	const marks = page.locator('#canvas .selectionElement[stroke="#ff00ff" i]:visible')
	/** The middle of the mark, in cm */
	const markedAt = () =>
		marks.evaluate((mark: SVGGraphicsElement) => {
			const { x, y, width, height } = mark.getBoundingClientRect()
			const middle = new DOMPoint(x + width / 2, y + height / 2)
			const point = middle.matrixTransform(mark.ownerSVGElement.getScreenCTM().inverse())
			return [point.x, -point.y].map((value) => Math.round((value * 2.54) / 96))
		})
	await app.importText(
		saveFile(
			{ type: "rect", position: { x: 2 * cm, y: -2 * cm }, size: { x: cm, y: cm }, stroke: { width: "0.4pt" } },
			{
				type: "group",
				components: [
					{ type: "node", id: "npn", position: { x: 5 * cm, y: -5 * cm } },
					{ type: "node", id: "ground", position: { x: 9 * cm, y: -5 * cm } },
				],
			}
		)
	)
	await app.resetView()
	await app.click(2, 7)
	await app.tab("Layers")
	await expect(marks).toHaveCount(0)
	await layer("Rectangle").hover()
	await expect(marks).toHaveCount(1)
	expect(await markedAt()).toEqual([2, 2])
	await layer("Group").hover()
	await expect(marks).toHaveCount(1)
	expect((await markedAt())[0]).toBe(7)
	// only the member, not its group
	await layers.getByRole("button", { name: "Members of the group" }).click()
	await layer("NPN").hover()
	await expect(marks).toHaveCount(1)
	expect((await markedAt())[0]).toBe(5)
	await page.locator("#propertiesTitle").hover()
	await expect(marks).toHaveCount(0)

	// also gone if the layer disappears under the mouse, and hovering changes neither the selection nor the circuit
	await layer("Rectangle").locator("button[aria-pressed]").click()
	// nothing in this tab moves with a selection, so the mouse is still on the layer
	await expect(marks).toHaveCount(1)
	await app.press("Delete")
	await expect(layer("Rectangle")).toHaveCount(0)
	await page.locator("#propertiesTitle").hover()
	await expect(marks).toHaveCount(0)
	await app.press("Control+z")
	expect(await app.components()).toHaveLength(2)
})

test("the list of layers doesn't move when something is selected", async ({ app, page }) => {
	const layers = page.getByRole("region", { name: "Layers" })
	const heights = () =>
		layers.locator("button").evaluateAll((all) => all.map((button) => Math.round(button.getBoundingClientRect().y)))
	const toFront = app.button("To the front")
	await load(app, node("circ", 2, 2), node("npn", 4, 2))
	await app.click(8, 6)
	await app.tab("Layers")
	const before = await heights()
	await expect(toFront).toBeDisabled()

	await layers.locator("button[aria-pressed]").last().click()
	await expect(app.panelTitle).not.toHaveText("Nothing selected")
	await expect(toFront).toBeEnabled()
	expect(await heights()).toEqual(before)
	await toFront.click()
	expect(await ids(app)).toEqual(["npn", "circ"])

	await app.press("Control+a")
	await expect(app.panelTitle).toHaveText("2 components")
	expect(await heights()).toEqual(before)
	await app.click(8, 6)
	await expect(toFront).toBeDisabled()
	expect(await heights()).toEqual(before)
})
