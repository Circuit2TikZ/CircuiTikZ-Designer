import { App, expect, saveFile, test } from "./app"
import { countDrawn, expectNothingStuck, expectUsable } from "./usable"

const cm = 96 / 2.54
const at = (x: number, y: number) => ({ x: x * cm, y: -y * cm })
const stroke = { width: "0.4pt" }

/** One component of each kind, in the area from (2, 4) to (11, 8) */
const circuit = saveFile(
	{ type: "path", id: "american resistor", points: [at(2, 7), at(4, 7)], label: { value: "R_1" } },
	{ type: "node", id: "nmos", position: at(6, 7) },
	{ type: "wire", points: [at(2, 5), at(4, 4)], directions: ["-|"], stroke },
	{ type: "rect", position: at(7, 4.5), size: { x: 2 * cm, y: cm }, stroke, text: { text: "text" } },
	{ type: "polygon", points: [at(9, 4), at(11, 4), at(10, 5)], stroke },
	{ type: "group", components: [{ type: "node", id: "npn", position: at(9, 7) }] },
	// everything between them is visible, also the free area at the bottom where the tests place something
	{ type: "node", id: "ground", position: at(1, 0.5) },
	{ type: "node", id: "ground", position: at(14, 9) }
)

/** Clicks the component at a point, which selects it */
const select = async (app: App, x: number, y: number) => {
	await app.click(x, y)
	await expect(app.panelTitle).not.toHaveText("General settings")
}
const hold = async (app: App, x: number, y: number) => {
	await app.move(x, y)
	await app.page.mouse.down()
}
const fromLibrary = async (app: App, title: string) => {
	await app.page.locator("#addComponentButton").click()
	await app.page.locator(`.libComponent[title="${title}"]`).click()
	await expect(app.page.locator("#leftOffcanvas")).toBeHidden()
}

/** What the user is doing when the interruption comes */
const gestures: Record<string, (app: App) => Promise<void>> = {
	"placing a resistor, no click yet": async (app) => {
		await app.press("r")
		await app.move(3, 2)
	},
	"placing a resistor, mouse held for the second end": async (app) => {
		await app.press("r")
		await app.click(3, 2)
		await hold(app, 5, 2)
	},
	"placing a transistor, mouse held": async (app) => {
		await app.press("n")
		await hold(app, 4, 2)
	},
	"drawing a wire, mouse held": async (app) => {
		await app.press("w")
		await app.click(3, 2)
		await hold(app, 5, 3)
	},
	"drawing an ellipse, mouse held": async (app) => {
		await fromLibrary(app, "Ellipse")
		await app.click(3, 2)
		await hold(app, 5, 3)
	},
	"drawing a polygon": async (app) => {
		await fromLibrary(app, "Polygon")
		await app.click(3, 2)
		await app.click(5, 2)
		await app.move(4, 3)
	},
	"mouse held on a component": (app) => hold(app, 3, 7),
	"mouse held on a transistor": (app) => hold(app, 6, 7),
	"dragging a group": async (app) => {
		await hold(app, 8.7, 7)
		await app.move(8.7, 6, 3)
	},
	"dragging everything": async (app) => {
		await app.press("Control+a")
		await hold(app, 3, 7)
		await app.move(4, 6, 3)
	},
	"mouse held on the end of a resistor": async (app) => {
		await select(app, 3, 7)
		await hold(app, 4, 7)
	},
	"dragging the end of a resistor": async (app) => {
		await select(app, 3, 7)
		await hold(app, 4, 7)
		await app.move(5, 6, 3)
	},
	"dragging the corner of a rectangle": async (app) => {
		await select(app, 7, 4.5)
		await hold(app, 8, 5)
		await app.move(8.5, 5.5, 3)
	},
	"dragging a selection box": async (app) => {
		await hold(app, 1.5, 8)
		await app.move(8, 3, 3)
	},
	"moving the canvas": async (app) => {
		await app.move(5, 2)
		await app.page.mouse.down({ button: "right" })
		await app.move(6, 3, 3)
	},
	"erasing": async (app) => {
		await app.press("Delete")
		await hold(app, 3, 6)
		await app.move(3, 7.2, 4)
	},
	"typing a label": async (app) => {
		await select(app, 3, 7)
		const inputs = app.page.locator("#propertiesEntries input")
		const index = await inputs.evaluateAll((all: HTMLInputElement[]) => all.findIndex((i) => i.value == "R_1"))
		await inputs.nth(index).fill("R_{2")
	},
	"dragging a slider": async (app) => {
		await select(app, 6, 7)
		await app.page.locator('#propertiesEntries input[type="range"]').first().hover()
		await app.page.mouse.down()
	},
	"holding an arrow key": async (app) => {
		await select(app, 3, 7)
		await app.page.keyboard.down("ArrowRight")
	},
}

const key = (name: string) => (app: App) => app.press(name)
/** Another browser tab is shown, and this one again */
const leave = (app: App) =>
	app.page.evaluate(() => {
		for (const state of ["hidden", "visible"]) {
			Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
			document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
		}
	})

/** What comes in between */
const interruptions: Record<string, (app: App) => Promise<unknown>> = {
	"undo": key("Control+z"),
	"undo and redo": async (app) => {
		await app.press("Control+z")
		await app.press("Control+y")
	},
	"Delete": key("Delete"),
	"Escape": key("Escape"),
	"Enter": key("Enter"),
	"select all, copy, paste": async (app) => {
		await app.press("Control+a")
		await app.press("Control+c")
		await app.press("Control+v")
	},
	"select all and cut": async (app) => {
		await app.press("Control+a")
		await app.press("Control+x")
	},
	"rotate": key("Control+r"),
	"another resistor": key("r"),
	"a wire": key("w"),
	"the library": key("q"),
	"save": key("Control+s"),
	"export TikZ": key("Control+e"),
	"export SVG": key("Control+Shift+E"),
	"arrow keys": async (app) => {
		await app.press("ArrowUp")
		await app.press("ArrowLeft")
	},
	"zoom": (app) => app.page.mouse.wheel(0, 300),
	"right click": async (app) => {
		await app.page.mouse.down({ button: "right" })
		await app.page.mouse.up({ button: "right" })
	},
	"left click with the right button held": async (app) => {
		await app.page.mouse.down({ button: "right" })
		await app.page.mouse.down()
		await app.page.mouse.up()
		await app.page.mouse.up({ button: "right" })
	},
	"release over the properties": async (app) => {
		await app.page.locator("#propertiesTitle").hover({ force: true })
		await app.page.mouse.up()
	},
	"another browser tab": leave,
	"smaller window": (app) => app.page.setViewportSize({ width: 900, height: 600 }),
}

// Known bugs, see known-bugs.spec.ts: these combinations are left out until they are fixed
/** The held component is removed or loses its handler: that throws an error halfway, or isn't an undo step */
const dragStops = [
	"undo",
	"undo and redo",
	"Delete",
	"select all, copy, paste",
	"select all and cut",
	"another resistor",
	"a wire",
	"export SVG",
]
const knownBugs: Record<string, string[]> = {
	// the resistor has no points yet, but is already part of the circuit
	"placing a resistor, no click yet": [
		"select all, copy, paste",
		"select all and cut",
		"export TikZ",
		"another browser tab",
	],
	"dragging a slider": ["another resistor"],
	"mouse held on a component": dragStops,
	"mouse held on a transistor": dragStops,
	"mouse held on the end of a resistor": [...dragStops, "right click", "left click with the right button held"],
	"dragging a group": dragStops,
	"dragging everything": dragStops,
	"dragging the end of a resistor": ["export SVG", "left click with the right button held"],
	"dragging the corner of a rectangle": ["export SVG", "left click with the right button held"],
	// what is erased already isn't an undo step yet
	"erasing": ["Escape", "the library", "save", "export TikZ", "export SVG"],
	// the canvas doesn't notice that the mouse is released
	"dragging a selection box": [
		"Delete",
		"another resistor",
		"a wire",
		"the library",
		"save",
		"export TikZ",
		"export SVG",
	],
}

// One page per gesture for all interruptions, loading the app each time would take most of the time
for (const [gesture, begin] of Object.entries(gestures)) {
	test(`nothing interrupts ${gesture} badly`, async ({ app, page, errors }) => {
		test.setTimeout(90_000)
		const empty = await countDrawn(app)
		const viewport = page.viewportSize()
		for (const [interruption, interrupt] of Object.entries(interruptions)) {
			if (knownBugs[gesture]?.includes(interruption)) continue
			try {
				await app.importText(circuit)
				// something to undo
				await app.place("g", [12, 2])
				// nothing is selected
				await app.click(1.2, 2)
				await expect(app.panelTitle).toHaveText("General settings")
				await begin(app)
				await interrupt(app)
				// the user goes on, without noticing
				await page.mouse.move(400, 500, { steps: 2 })
				await page.mouse.up()
				await expectNothingStuck(app, empty)
				expect(errors, "errors in the console").toEqual([])
				await page.setViewportSize(viewport)
			} catch (error) {
				throw new Error(`${gesture}, then ${interruption}: ${(error as Error).message}`, { cause: error })
			}
		}
		await expectUsable(app)
	})
}
