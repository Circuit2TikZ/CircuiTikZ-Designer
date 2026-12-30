import { App, expect, saveFile, test } from "./app"
import { emptyCanvas, expectUsable } from "./usable"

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
	"placing a resistor, one end placed": async (app) => {
		await app.press("r")
		await app.click(3, 2)
		await app.move(5, 2)
	},
	"placing a resistor, mouse held for the first end": async (app) => {
		await app.press("r")
		await hold(app, 3, 2)
	},
	"placing a resistor, mouse held for the second end": async (app) => {
		await app.press("r")
		await app.click(3, 2)
		await hold(app, 5, 2)
	},
	"placing a transistor": async (app) => {
		await app.press("n")
		await app.move(4, 2)
	},
	"placing a transistor, mouse held": async (app) => {
		await app.press("n")
		await hold(app, 4, 2)
	},
	"drawing a wire, two points placed": async (app) => {
		await app.press("w")
		await app.click(3, 2)
		await app.click(5, 3)
		await app.move(6, 2)
	},
	"drawing a wire, mouse held": async (app) => {
		await app.press("w")
		await app.click(3, 2)
		await hold(app, 5, 3)
	},
	"drawing a rectangle": async (app) => {
		await fromLibrary(app, "Rectangle/Text")
		await app.click(3, 2)
		await app.move(5, 3)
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
	"dragging a component": async (app) => {
		await hold(app, 3, 7)
		await app.move(4, 6, 3)
	},
	"dragging a transistor": async (app) => {
		await hold(app, 6, 7)
		await app.move(6, 6, 3)
	},
	"dragging a group": async (app) => {
		await hold(app, 9, 7)
		await app.move(9, 6, 3)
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
	"dragging a point of a wire": async (app) => {
		await select(app, 3, 5)
		await hold(app, 4, 4)
		await app.move(5, 3, 3)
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
	"adding with a selection box": async (app) => {
		await select(app, 3, 7)
		await app.page.keyboard.down("Shift")
		await hold(app, 5, 8)
		await app.move(8, 6, 3)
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
const leave = (kind: string) => (app: App) =>
	app.page.evaluate((kind) => {
		if (kind == "blur") return void window.dispatchEvent(new Event("blur"))
		// another browser tab is shown, and this one again
		for (const state of ["hidden", "visible"]) {
			Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
			document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
		}
	}, kind)

/** What comes in between */
const interruptions: Record<string, (app: App) => Promise<unknown>> = {
	"undo": key("Control+z"),
	"undo everything": async (app) => {
		for (let i = 0; i < 4; i++) await app.press("Control+z")
	},
	"undo and redo": async (app) => {
		await app.press("Control+z")
		await app.press("Control+y")
	},
	"redo": key("Control+y"),
	"Delete": key("Delete"),
	"Delete twice": async (app) => {
		await app.press("Delete")
		await app.press("Delete")
	},
	"Escape": key("Escape"),
	"Enter": key("Enter"),
	"select all": key("Control+a"),
	"select all and Delete": async (app) => {
		await app.press("Control+a")
		await app.press("Delete")
	},
	"copy and paste": async (app) => {
		await app.press("Control+c")
		await app.press("Control+v")
	},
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
	"flip": key("Shift+X"),
	"another resistor": key("r"),
	"a transistor": key("n"),
	"a wire": key("w"),
	"a text": key("t"),
	"the library": key("q"),
	"save": key("Control+s"),
	"load": key("Control+o"),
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
	"window loses the focus": leave("blur"),
	"another browser tab": leave("hidden"),
	"smaller window": (app) => app.page.setViewportSize({ width: 900, height: 600 }),
}

// Known bugs, see also known-bugs.spec.ts. These cases are expected to fail. When a bug is fixed, they "pass
// unexpectedly": remove them here.
/** The held component or handle is removed, which throws an error halfway (`dragEnd` without an event) */
const removed = [
	"undo",
	"undo everything",
	"undo and redo",
	"Delete",
	"Delete twice",
	"select all and Delete",
	"select all and cut",
]
/** The same error when the selection mode ends, which removes the drag handlers */
const modeEnds = ["another resistor", "a transistor", "a wire", "a text", "export SVG", "select all, copy, paste"]
/** The symbol has no points yet, but is already part of the circuit */
const noPoints = ["select all, copy, paste", "select all and cut", "export TikZ", "another browser tab"]
/** The handle is removed, so the drag ends without an undo step */
const handleRemoved = ["select all", "export SVG", "left click with the right button held"]
const knownBugs: Record<string, string[]> = {
	"placing a resistor, no click yet": noPoints,
	"placing a resistor, mouse held for the first end": noPoints,
	"mouse held on a component": [...removed, ...modeEnds],
	"mouse held on a transistor": [...removed, ...modeEnds],
	"dragging a component": [...removed, ...modeEnds],
	"dragging a transistor": ["Delete", "Delete twice", ...modeEnds],
	"dragging everything": [...removed, ...modeEnds, "copy and paste"],
	"mouse held on the end of a resistor": [
		...removed,
		...modeEnds,
		"select all",
		"copy and paste",
		"right click",
		"left click with the right button held",
	],
	"dragging the end of a resistor": handleRemoved,
	"dragging a point of a wire": handleRemoved,
	"dragging the corner of a rectangle": handleRemoved,
	// what is erased already isn't an undo step yet
	"erasing": ["Escape", "the library", "save", "load", "export TikZ", "export SVG"],
	// the shortcut works during the drag, and the symbol without points is saved
	"dragging a slider": ["another resistor"],
}

// All combinations take long. By default, every gesture is tested with every eighth interruption, and every
// interruption with every eighth gesture. All of them: `npm run test:browser:all`
const all = !!process.env.ALL_INTERRUPTIONS

for (const [gestureIndex, [gesture, begin]] of Object.entries(gestures).entries()) {
	test.describe(gesture, () => {
		for (const [index, [interruption, interrupt]] of Object.entries(interruptions).entries()) {
			if (!all && (gestureIndex + index) % 8 != 0) continue
			test(interruption, async ({ app }) => {
				test.fail(!!knownBugs[gesture]?.includes(interruption), "known bug")
				const empty = await emptyCanvas(app)
				await app.importText(circuit)
				// something to undo
				await app.place("g", [12, 2])
				await app.place("g", [12, 4])
				// nothing is selected
				await app.click(1.2, 2)
				await expect(app.panelTitle).toHaveText("General settings")
				await begin(app)
				await interrupt(app)
				// the user goes on, without noticing
				await app.page.mouse.move(400, 500, { steps: 2 })
				await app.page.mouse.up()
				await expectUsable(app, empty)
			})
		}
	})
}
