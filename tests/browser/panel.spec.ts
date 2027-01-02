import { expect, saveFile, test } from "./app"

test("style, color and options are changed, also of several components at once", async ({ app }) => {
	// the style of a component
	{
		await app.place("r", [2, 5], [4, 5])
		await app.fill(app.number("Line width"), "1.5")
		await app.fill(app.number("Scale"), "2")
		await app.orientation("Mirror").click()
		const [resistor] = await app.components()
		expect(resistor.mirror).toBe(true)
		const tikz = await app.exportTikz()
		expect(tikz).toContain("line width=1.5pt")
		expect(tikz).toContain("mirror")

		await app.press("Control+z")
		expect(await app.exportTikz()).not.toContain("mirror")
		expect(await app.exportTikz()).toContain("line width=1.5pt")
	}
	await app.clear()

	// a color is changed
	{
		await app.place("r", [2, 5], [4, 5])
		await app.tab("Component")
		await app.pickColor("Color", "#ff0000")
		expect(await app.exportTikz()).toMatch(/color=\{?rgb,255:red,255;green,0;blue,0/)
		await app.reset("Color")
		expect(await app.exportTikz()).not.toContain("rgb")
	}
	await app.clear()

	// options of a symbol
	{
		await app.place("n", [4, 4])
		await app.toggle("bodydiode").click()
		expect(await app.exportTikz()).toContain("bodydiode")
		await app.reset("bodydiode")
		expect(await app.exportTikz()).toContain("\\node[nmos] at")
	}
	await app.clear()

	// several components are changed
	{
		await app.place("r", [2, 5], [4, 5])
		await app.place("c", [2, 3], [4, 3])
		await app.press("Control+a")
		await expect(app.panelTitle).toHaveText("2 components")
		await app.fill(app.number("Line width"), "2")
		expect((await app.exportTikz()).match(/line width=2pt/g)).toHaveLength(2)
		await app.press("Control+z")
		expect(await app.exportTikz()).not.toContain("line width")
	}
})

test("names stay unique, and typing changes only the text", async ({ app, page }) => {
	// two components can't
	{
		await app.importText("\\node[circ] (A) at (2, 2) {}; \\node[circ] (B) at (4, 2) {};")
		await app.resetView()
		await app.click(6, 6)
		await app.click(4, 2)
		const name = app.property("Name")
		await expect(name).toHaveValue("B")
		await name.fill("A")
		await expect(name).toHaveAttribute("aria-invalid", "true")
		await name.blur()
		await expect(name).toHaveValue("B")
		expect((await app.components()).map((component) => component.name)).toEqual(["A", "B"])
	}
	await app.clear()

	// the text of a box
	{
		await app.place("t", [2, 5], [6, 3])
		await app.fill(app.property("Text", "textarea"), "50% of $\\frac{a}{b}$ & more")
		await expect(page.locator("#canvas tspan", { hasText: "50%" }).first()).toBeAttached()
		expect(await app.exportTikz()).toContain("50\\% of $\\frac{a}{b}$ \\& more")
	}
	await app.clear()

	// keys in a text field
	{
		await app.place("r", [2, 5], [4, 5])
		await app.setLabel("")
		// without a text, there is no label
		await expect(app.button("Label")).toHaveAttribute("aria-pressed", "false")
		await expect(app.label).toHaveCount(0)
		await app.button("Label").click()
		await expect(app.label).toHaveValue("X")
		// but the field stays while another text is typed
		await app.label.clear()
		await app.page.keyboard.type("rwxgn")
		for (const key of ["Backspace", "Delete", "ArrowLeft", "Enter"]) await app.press(key)
		await expect(app.label).toHaveValue("rwxg")
		await app.label.blur()
		const components = await app.components()
		expect(components).toHaveLength(1)
		expect(components[0]).toMatchObject({ label: { value: "$rwxg$" } })
	}
})

test("a label with a wrong or strange formula breaks nothing and can be corrected", async ({ app }) => {
	await app.place("r", [2, 5], [4, 5])
	const formulas = [
		"\\frac{1",
		"{",
		"\\",
		"}",
		"\\unknown",
		"a^b^c",
		"%",
		"\\begin{matrix}",
		"x".repeat(500),
		"äΩ→😀",
	]
	for (const formula of formulas) {
		await app.setLabel(formula)
		expect((await app.components())[0].label, formula).toMatchObject({ value: `$${formula}$` })
		await app.exportTikz()
	}
	await app.exportSvg()
	await app.press("Control+a")
	await app.setLabel("R_1")
	expect(await app.exportTikz()).toContain("$R_1$")
	await app.press("Control+z")
	expect((await app.components())[0].label).toMatchObject({ value: `$${formulas.at(-1)}$` })
})

test("a label is a formula, a text, or a text with formulas", async ({ app }) => {
	const saved = async () => ((await app.components())[0].label as { value: string })?.value
	await app.place("r", [2, 5], [4, 5])
	await app.setLabel("R_1")
	expect(await saved()).toBe("$R_1$")

	// as a text, it would stop LaTeX: that is shown, but the text is kept
	await app.button("A formula. Click for normal text.").click()
	await expect(app.label).toHaveAttribute("aria-invalid", "true")
	await expect(app.panel).toContainText("_ needs $ around it")
	expect(await saved()).toBe("R_1")

	// the second $ doesn't change the field while it is typed
	await app.label.fill("")
	await app.label.pressSequentially("$R_1$ load")
	await expect(app.label).toHaveValue("$R_1$ load")
	await app.label.blur()
	await expect(app.label).not.toHaveAttribute("aria-invalid")
	expect(await app.exportTikz()).toContain("l={$R_1$ load}")

	// one step back for each change
	await app.button("Normal text. Click for a formula.").click()
	await expect(app.label).toHaveValue("{R_1}\\text{ load}")
	for (const text of ["$R_1$ load", "R_1", "$R_1$"]) {
		await app.press("Control+z")
		expect(await saved()).toBe(text)
	}
	await expect(app.label).toHaveValue("R_1")
})

test("a tooltip is shown for a property", async ({ app, page }) => {
	await app.place("n", [4, 4])
	await app.selectionBar.getByRole("button", { name: "Delete" }).hover()
	await expect(page.locator("[data-slot=tooltip-content]")).toContainText("Del")
	await app.move(2, 2)
	await expect(page.locator("[data-slot=tooltip-content]")).toHaveCount(0)
})

test("changed labels leave no glyphs behind", async ({ app, page }) => {
	const glyphs = () => page.locator("#canvas").evaluate((canvas) => canvas.querySelectorAll("defs path").length)
	await app.place("r", [2, 5], [4, 5])
	const before = await glyphs()
	await app.setLabel("R_{12}")
	const once = await glyphs()
	expect(once).toBeGreaterThan(before)
	for (let i = 0; i < 5; i++) {
		await app.press("Control+z")
		await app.press("Control+y")
	}
	expect(await glyphs()).toBe(once)
	await app.press("Control+a")
	await app.press("Delete")
	expect(await glyphs()).toBe(before)
})

test("numbers change a component and its pins, and come back from the exported code", async ({ app }) => {
	await app.importText("\\node[rotary switch <->=4 in 60 wiper 20] at (4,4) {};")
	expect(await app.hasReport()).toBe(false)
	const contacts = () => app.page.locator("#components > g.draggable use, #components > g.draggable path").count()
	const before = await contacts()
	const start = await app.components()
	const positions = app.number("Positions")
	await expect(positions).toHaveValue("4")
	await app.fill(positions, "9")
	await app.fill(app.number("Wiper angle"), "-45")
	expect(await contacts()).toBeGreaterThan(before)
	const changed = await app.components()
	expect(changed[0].options).toEqual({
		"multipoles/rotary/channels": 9,
		"multipoles/rotary/angle": 60,
		"multipoles/rotary/wiper": -45,
		"multipoles/rotary/arrow": "both",
	})

	// a wire snaps to the third contact, 30 degrees up, which isn't on the grid
	const tikz = await app.exportTikz()
	await app.resetView()
	await app.press("w")
	await app.click(7, 4)
	await app.click(4.36, 4.38)
	await app.press("Enter")
	await app.press("Escape")
	const wire = (await app.components())[1]
	expect((-wire.points.at(-1).y / 96) * 2.54).toBeCloseTo(4.363, 2)

	for (let i = 0; i < 3; i++) await app.press("Control+z")
	expect(await app.components()).toEqual(start)
	await app.clear()
	await app.importText(tikz)
	expect(await app.hasReport()).toBe(false)
	expect(await app.components()).toEqual(changed)
})

test("the pins of a flip-flop get labels", async ({ app, page }) => {
	const text = (pin: string) => page.locator(`[aria-label="Text of ${pin}"]`)
	const button = (name: string, pin: string) => page.locator(`button[aria-label="${name}, ${pin}"]`)
	const key = (name: string) => `multipoles/flipflop/${name}`
	await app.pick("Generic flip-flop")
	await app.click(5, 5)
	await app.press("Escape")

	await text("pin 1").fill("EN $x_1$")
	await text("pin 2").fill("5 €")
	await text("pin 6").fill("\\ctikztextnot{Q}")
	await text("pin 4").fill("0.50")
	await button("Clock input", "pin 3").click()
	await button("Negated", "up").click()
	const options = {
		[key("t1")]: "EN $x_1$",
		[key("t2")]: "5 €",
		[key("t4")]: "0.50",
		[key("t6")]: "\\ctikztextnot{Q}",
		[key("c3")]: 1,
		[key("nu")]: 1,
	}
	const [flipflop] = await app.components()
	expect(flipflop.options).toEqual(options)

	// the last valid text stays
	await text("pin 1").fill("Q_1")
	await expect(app.panel).toContainText("needs $ around it")
	await text("pin 2").focus()
	await expect(text("pin 1")).toHaveValue("EN $x_1$")

	// each change is one undo step
	await text("pin 2").fill("a longer text")
	await app.click(1, 1)
	await app.press("Control+z")
	expect(await app.components()).toEqual([flipflop])

	const tikz = await app.exportTikz()
	await app.clear()
	await app.importText(tikz)
	expect((await app.components())[0].options).toEqual(options)
	expect(await app.exportTikz()).toBe(tikz)
	expect((await app.exportSvg()).toLowerCase()).not.toContain("<text")
})

test("the pin whose row is used is marked on the canvas", async ({ app, page }) => {
	await app.importText("\\node[flipflop D] at (4, 5) {};")
	await app.press("Control+a")
	await expect(page.locator("#propertiesId")).toHaveText("flipflop D")
	// the import leaves the mouse over the panel
	await app.move(2.4, 4)
	const marks = page.locator("#canvas .pinHighlight")
	const row = (name: string) =>
		app.panel.getByRole("table", { name: "Pins" }).getByRole("row").filter({ hasText: name })
	await expect(marks).toHaveCount(0)
	await row("1").hover()
	await expect(marks).toHaveCount(1)
	const left = (await marks.boundingBox()).x
	await row("6").hover()
	await expect(marks).toHaveCount(1)
	expect((await marks.boundingBox()).x).toBeGreaterThan(left + 50)
	// without the mouse, the field with the focus counts
	await row("1").getByRole("textbox").focus()
	await app.move(2.4, 4)
	await expect.poll(async () => (await marks.boundingBox())?.x).toBeCloseTo(left, 0)
	await app.press("Escape")
	await app.click(2.4, 4)
	await expect(marks).toHaveCount(0)
})

test("labels of several flip-flops at once, and back to those of the symbol", async ({ app, page }) => {
	await app.importText("\\node[flipflop D] at (2, 5) {}; \\node[flipflop JK] at (6, 5) {};")
	const start = await app.components()
	await app.press("Control+a")
	const first = page.locator('[aria-label="Text of pin 1"]')
	await expect(first).toHaveValue("")
	await expect(first).toHaveAttribute("placeholder", "mixed")
	await expect(page.locator('[aria-label="Text of pin 6"]')).toHaveValue("Q")
	await first.fill("D")
	const [d, jk] = await app.components()
	expect(d).toEqual(start[0])
	expect(jk.options).toEqual({ "multipoles/flipflop/t1": "D" })
	await first.fill("J")
	expect((await app.components())[1]).toEqual(start[1])
})

test("the pins of a multiplexer get labels, also when their number changes", async ({ app, page }) => {
	const text = (pin: string) => page.locator(`[aria-label="Text of ${pin}"]`)
	const button = (name: string, pin: string) => page.locator(`button[aria-label="${name}, ${pin}"]`)
	const rows = page.locator('[aria-label^="Text of "]')
	const key = (name: string) => `multipoles/muxdemux/label/${name}`
	await app.importText("\\node[muxdemux, muxdemux label={LU1=u, N=top, R3=r}] at (4, 5) {};")
	await app.press("Control+a")
	await expect(rows).toHaveCount(12)

	await text("left 1").fill("0.50")
	await text("bottom 2").fill("$S_1$")
	await button("Clock input", "left 8").click()
	await button("Negated", "right 1").click()
	const labels = {
		[key("L1")]: "0.50",
		[key("cL8")]: 1,
		[key("nR1")]: 1,
		[key("B2")]: "$S_1$",
		// not in the panel, or without a pin
		[key("LU1")]: "u",
		[key("N")]: "top",
		[key("R3")]: "r",
	}
	const [mux] = await app.components()
	expect(mux.options).toEqual(labels)

	// a label waits for its pin
	await app.number("Left pins").fill("2")
	await app.click(1, 1)
	await app.press("Control+a")
	await expect(rows).toHaveCount(6)
	await expect(text("left 8")).toHaveCount(0)
	await app.number("Right pins").fill("3")
	await expect(rows).toHaveCount(8)
	await expect(text("right 3")).toHaveValue("r")
	await app.click(1, 1)
	expect((await app.components())[0].options).toEqual({
		...labels,
		"multipoles/muxdemux/NL": 2,
		"multipoles/muxdemux/NR": 3,
	})

	const tikz = await app.exportTikz()
	const saved = await app.components()
	for (let i = 0; i < 2; i++) await app.press("Control+z")
	expect(await app.components()).toEqual([mux])
	await app.press("Control+a")
	await expect(rows).toHaveCount(12)

	await app.clear()
	await app.importText(tikz)
	expect(await app.hasReport()).toBe(false)
	expect((await app.components())[0].options).toEqual(saved[0].options)
	expect(await app.exportTikz()).toBe(tikz)
	expect((await app.exportSvg()).toLowerCase()).not.toContain("<text")
})

test("labels of several multiplexers: the pins that all of them have", async ({ app, page }) => {
	const rows = page.locator('[aria-label^="Text of "]')
	await app.importText(
		"\\node[muxdemux, muxdemux def={NL=2}] at (2, 5) {}; \\node[muxdemux, muxdemux def={NL=4, NB=0}] at (7, 5) {};"
	)
	await app.press("Control+a")
	await expect(rows).toHaveCount(3)
	await page.locator('[aria-label="Text of left 2"]').fill("x")
	for (const component of await app.components()) {
		expect(component.options["multipoles/muxdemux/label/L2"]).toBe("x")
	}
	// the rows follow the number of pins
	await app.number("Left pins").fill("5")
	await expect(rows).toHaveCount(6)
	await expect(page.locator('[aria-label="Text of left 2"]')).toHaveValue("x")
})

test("the texts of blocks are typed in the panel", async ({ app, page }) => {
	const field = (name: string) => page.locator(`input[aria-label="${name}"]`)
	await app.importText(
		"\\draw (0, 5) to[twoport] (3, 5) (4, 5) to[twoportsplit, t1=A] (7, 5); \\node[fourport, t={a, b}] at (9, 5) {};"
	)
	const start = await app.components()
	// the import selects everything
	await app.click(1.5, 3)
	await app.click(1.5, 5)
	await field("Text").fill("0.50")
	await expect(page.locator('button[aria-label^="Clock input"]')).toHaveCount(0)
	await field("Text").fill("\\small $x_1$")
	// the last valid text stays
	await field("Text").fill("x_1")
	await expect(app.panel).toContainText("needs $ around it")
	await app.click(5.5, 5)
	await expect(field("Input text")).toHaveValue("A")
	await field("Output text").fill("50 \\%")
	await app.click(1.5, 3)
	const [twoport, split, fourport] = await app.components()
	expect(twoport.options).toEqual({ t: "\\small $x_1$" })
	expect(split.options).toEqual({ t1: "A", t2: "50 \\%" })
	expect(fourport.options).toEqual({ t: "a, b" })

	const tikz = await app.exportTikz()
	for (let i = 0; i < 2; i++) await app.press("Control+z")
	expect(await app.components()).toEqual(start)
	await app.clear()
	await app.importText(tikz)
	expect(await app.hasReport()).toBe(false)
	expect((await app.components()).map((c) => c.options)).toEqual([twoport, split, fourport].map((c) => c.options))
	expect(await app.exportTikz()).toBe(tikz)
	expect((await app.exportSvg()).toLowerCase()).not.toContain("<text")

	// both have a text
	await app.clear()
	await app.importText("\\draw (0, 5) to[amp, t=G] (3, 5) (4, 5) to[register] (7, 5);")
	await app.press("Control+a")
	await expect(field("Text")).toHaveAttribute("placeholder", "mixed")
	await field("Text").fill("R")
	expect((await app.components()).map((c) => c.options)).toEqual([{ t: "R" }, { t: "R" }])
})

test("transistors with several emitters, multiplexers and displays are placed from the library", async ({
	app,
	page,
}) => {
	await app.pick("NPN (multi-terminal)")
	await app.click(4, 5)
	await app.press("Escape")
	await app.number("Collectors").fill("3")
	await app.number("Collectors").press("Enter")
	await app.number("Emitters").fill("2")
	await app.number("Emitters").press("Enter")
	expect(await app.exportTikz()).toContain("\\node[bjtnpn, collectors=3, emitters=2]")
	await app.clear()

	await app.pick("Arithmetic logic unit (ALU)")
	await app.click(4, 5)
	await app.press("Escape")
	expect(await app.exportTikz()).toContain("\\node[ALU]")
	await app.clear()

	await app.pick("Seven segment display")
	await app.click(4, 5)
	await app.press("Escape")
	await app.choose("Digit", "0")
	await app.choose("Dot", "off")
	await app.choose("Box", "on")
	const [display] = await app.components()
	expect(display.options).toEqual({ "seven seg/value": 0, "seven seg/dot": "off", "seven seg/box": "on" })
	const tikz = await app.exportTikz()
	expect(tikz).toContain("circuitikz/seven seg/value=0")
	await app.clear()
	await app.importText(tikz)
	expect((await app.components())[0].options).toEqual(display.options)
})

test("the sizes and colors of a seven segment display", async ({ app }) => {
	await app.importText("\\node[seven segment val=5 dot on box on] at (2,-2) {}; \\node[bare7seg] at (4,-2) {};")
	await app.press("Control+a")
	/** The color of a default is only shown, not named */
	const shown = (label: string) => app.color(label).locator("span").first()
	await expect(shown("Color on")).toHaveCSS("background-color", "rgb(255, 0, 0)")
	await expect(shown("Color off")).toHaveCSS("background-color", "rgb(230, 230, 230)")

	// of both displays
	await app.pickColor("Color on", "#008000")
	await app.fill(app.number("Segment thickness"), "2")
	const set = { "seven seg/color on": "rgb,255:red,0;green,128;blue,0", "seven seg/thickness": 2 }
	for (const { options } of await app.components()) expect(options).toMatchObject(set)
	await expect(app.page.locator('[stroke="rgb(0,128,0)"]').first()).toBeAttached()

	const tikz = await app.exportTikz()
	expect(tikz).toContain("circuitikz/seven seg/color on={rgb,255:red,0;green,128;blue,0}")
	expect(tikz).toContain("circuitikz/seven seg/thickness=2")
	const saved = (await app.components()).map(({ options }) => options)
	await app.clear()
	await app.importText(tikz)
	expect((await app.components()).map(({ options }) => options)).toEqual(saved)

	await app.press("Control+a")
	await app.reset("Color on")
	await expect(app.color("Color on")).toHaveText(/default/)
	for (const { options } of await app.components()) expect(options).not.toHaveProperty("seven seg/color on")
	await app.clear()

	// a color of the document can't be drawn, but it is kept
	await app.importText(
		"\\node[seven segment val=8 dot off box off, circuitikz/seven seg/color on=mycolor] at (2,-2) {};"
	)
	expect(await app.exportTikz()).toContain("circuitikz/seven seg/color on=mycolor")
	await expect(app.page.locator('[stroke="rgb(255,0,0)"]').first()).toBeAttached()
})

test("larger numbers than the ones of the slider can be typed, up to the limits of the component", async ({ app }) => {
	const type = async (label: string, value: string, shown = value) => {
		const input = app.number(label)
		await app.fill(input, value)
		await expect(input).toHaveValue(shown)
	}
	// as many pins as LaTeX draws, but both sides have the same number
	await app.importText("\\node[dipchip] at (4,4) {};")
	await type("Pins", "101", "102")
	await type("Width", "7.25")
	await type("Scale", "12")
	await type("Line width", "6")
	// LaTeX can't draw much larger ones
	await type("Width", "1000", "100")
	await type("Width", "7.25")
	await type("Pin spacing", "0.02")
	await type("Pin spacing", "99", "50")
	await type("Pin spacing", "0.4")
	await type("Scale", "1000", "100")
	await type("Scale", "12")
	await type("Line width", "1000", "20")
	await type("Line width", "6")
	const [chip] = await app.components()
	expect(chip.options).toEqual({
		"multipoles/dipchip/num pins": 102,
		"multipoles/dipchip/width": 7.25,
		"multipoles/dipchip/pin spacing": 0.4,
	})
	const tikz = await app.exportTikz()
	await app.clear()
	await app.importText(tikz)
	expect(await app.hasReport()).toBe(false)
	expect(await app.components()).toEqual([chip])
	// the app draws at most 1000
	await type("Scale", "1")
	await type("Pins", "99999", "1000")
	await app.clear()

	// angles don't have to be on the steps of the slider, but have limits
	await app.importText("\\node[rotaryswitch] at (4,4) {};")
	await type("Angle", "47")
	await type("Angle", "200", "180")
	await app.clear()

	// CircuiTikZ draws at most 16 inputs of the american gates. Several gates get the number that each one can have.
	await app.importText("\\node[american and port] at (4,4) {};\\node[ieeestd and port] at (8,4) {};")
	await app.press("Control+a")
	await app.fill(app.number("Inputs"), "40")
	expect((await app.components()).map((gate) => gate.options)).toEqual([
		{ "number inputs": 16 },
		{ "number inputs": 40 },
	])
})

test("the label and the stroke of a rectangle and an ellipse are changed together", async ({ app }) => {
	const shape = { size: { x: 100, y: 60 }, label: { value: "A" } }
	await app.importText(
		saveFile(
			{ type: "rect", position: { x: 0, y: 0 }, ...shape },
			{ type: "ellipse", position: { x: 0, y: 100 }, ...shape }
		)
	)
	await app.press("Control+a")
	await app.choose("Style", "dashed")
	await app.tab("Annotations")
	await app.choose("Position", "north east")
	const components = await app.components()
	expect(components.map(({ label }) => (label as { position: string }).position)).toEqual(["northeast", "northeast"])
	expect(components.map(({ stroke }) => stroke)).toEqual([{ style: "dashed" }, { style: "dashed" }])
	expect(await app.exportTikz()).toContain("dash pattern")
})

test("annotations are switched on and off, and come back with their texts", async ({ app }) => {
	const annotations = async () =>
		(await app.components()).map(({ label, voltage, current }) => [label, voltage, current])
	await app.importText(
		"\\draw (0, 5) to[american resistor, l=$R_1$, v=$U$] (3, 5) (4, 5) to[capacitor, l=$C_1$] (7, 5);"
	)
	const start = await app.save()
	const before = await annotations()
	await app.tab("Annotations")
	await expect(app.label).toHaveAttribute("placeholder", "mixed")
	await app.button("Label").click()
	await app.button("Current").click()
	const [[label, voltage, current], [other]] = await annotations()
	expect([label, other]).toEqual([undefined, undefined])
	expect(voltage).toEqual(before[0][1])
	expect(current).toMatchObject({ label: "$i$" })

	// each one has its own text again
	await app.button("Current").click()
	await app.button("Label").click()
	expect(await annotations()).toEqual(before)
	for (let i = 0; i < 4; i++) await app.press("Control+z")
	expect(await app.save()).toBe(start)
})

test("places and angles are typed, and follow what is done on the canvas", async ({ app }) => {
	await app.place("n", [4, 4])
	await app.place("r", [2, 2], [4, 2])
	await app.fill(app.number("End x"), "5.5")
	await app.fill(app.number("Start y"), "1")
	expect(await app.exportTikz()).toContain("(2, 1) to[american resistor] (5.5, 2)")
	// without a length, it has no direction
	await app.fill(app.number("End x"), "2")
	await app.fill(app.number("End y"), "1")
	await expect(app.number("End y")).toHaveValue("2")
	expect(await app.exportTikz()).toContain("(2, 1) to[american resistor] (2, 2)")

	await app.click(3.9, 4)
	await app.fill(app.number("Position x"), "6.1")
	await app.fill(app.number("Rotation"), "30")
	expect(await app.exportTikz()).toMatch(/nmos, rotate=30\] at \(6.1, 4\)/)
	await app.press("Control+z")
	await expect(app.number("Rotation")).toHaveValue("0")
	await app.drag([6, 4], [8, 5])
	await expect(app.number("Position x")).toHaveValue("8")
	await expect(app.number("Position y")).toHaveValue("5")
})

test("keys in a list or a popup don't change the circuit", async ({ app, page }) => {
	await app.place("r", [2, 5], [4, 5])
	const before = await app.save()
	await app.property("Start", "button").click()
	// "o" goes to the first entry that starts with it, as in every list
	for (const key of ["ArrowDown", "r", "Delete", "o"]) await app.press(key)
	expect(await app.components()).toEqual(JSON.parse(before).components)
	await app.property("Start", "button").click()
	await app.press("Escape")
	await expect(page.getByRole("listbox")).toHaveCount(0)
	await app.color("Color").click()
	await app.press("Delete")
	await app.press("Escape")
	await expect(page.getByRole("dialog")).toHaveCount(0)
	// only the popups were closed
	await expect(app.panelTitle).toHaveText("Resistor (american)")
	expect(await app.save()).toBe(before)
})

test("values return to their defaults, and picked colors are offered again", async ({ app, page }) => {
	await app.importText("\\draw (2, 4) to[european resistor, l=$R$, label distance=0.3cm] (6, 4);")
	await app.tab("Annotations")
	await expect(app.number("Gap")).toHaveValue("0.42")
	await app.reset("Gap")
	await expect(app.number("Gap")).toHaveValue("0.12")
	await expect(app.button("Gap: use the default")).toHaveCount(0)
	expect(await app.exportTikz()).not.toContain("label distance")
	// one undo step
	await app.press("Control+z")
	await expect(app.number("Gap")).toHaveValue("0.42")

	await app.tab("Component")
	await app.choose("Start", "circ")
	await app.reset("Start")
	expect((await app.components())[0]).not.toHaveProperty("poles")

	await app.pickColor("Color", "#123456")
	await app.resetView()
	await app.place("n", [4, 2])
	await app.color("Color").click()
	const recent = page.getByRole("group", { name: "Recently used" }).getByRole("button")
	await expect(recent).toHaveCount(1)
	await recent.click()
	expect((await app.components()).filter((each) => each.drawColor)).toHaveLength(2)
})

test("the header, the toolbars and the fields fit into a window of any width", async ({ app, page }) => {
	await app.importText("\\draw (2.1234, 4.1234) to[R] (16.1234, 4.1234);")
	await app.press("Control+a")
	// around the widths where the layout changes
	for (const width of [360, 400, 401, 719, 720, 743, 744, 1039, 1040, 1199, 1200, 1440]) {
		await page.setViewportSize({ width, height: 800 })
		const tooWide = () =>
			page.evaluate(() => {
				const canvas = document.querySelector("#canvasContainer").getBoundingClientRect()
				const toolbars = [...document.querySelectorAll("#toolbar [role=toolbar]")].filter((toolbar) => {
					const { left, right } = toolbar.getBoundingClientRect()
					return left < canvas.left || right > canvas.right
				})
				const header = [...document.querySelectorAll("#header > *")].filter(
					({ scrollWidth, clientWidth }) => scrollWidth > clientWidth
				)
				// with some room left, because other systems have wider fonts
				const context = document.createElement("canvas").getContext("2d")
				const fields = [...document.querySelectorAll<HTMLInputElement>("#properties input")].filter((input) => {
					const { font, paddingLeft, paddingRight } = getComputedStyle(input)
					// not `clientWidth`: it is without the padding in Chromium
					context.font = font
					const room = input.offsetWidth - 2 - parseFloat(paddingLeft) - parseFloat(paddingRight)
					return context.measureText(input.value).width * 1.1 > room
				})
				return [...toolbars, ...header, ...fields].map((e) => e.getAttribute("aria-label") ?? e.className)
			})
		await expect.poll(tooWide, `${width} px`).toEqual([])
	}
})
