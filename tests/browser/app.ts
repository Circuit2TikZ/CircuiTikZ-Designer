import { expect, test as base, type BrowserContext, type Page } from "@playwright/test"

/** What the tests read of a component in a save file */
export type SavedComponent = {
	type: string
	id?: string
	points?: { x: number; y: number }[]
	position?: { x: number; y: number }
	/** The members of a group */
	components?: SavedComponent[]
	[field: string]: unknown
}

/** A save file as an object, `version` 2 is the current format */
export const saveFile = (...components: object[]) => JSON.stringify({ version: 2, settings: {}, components })

/** Drives one browser tab with the app through its interface */
export class App {
	constructor(readonly page: Page) {}

	async open(url = "/") {
		await this.page.goto(url)
		await this.page.locator("#loading").waitFor({ state: "hidden" })
	}

	/** The position of a point of the drawing on the screen, in cm like in TikZ (y upwards) */
	toScreen(x: number, y: number) {
		return this.page.locator("#canvas").evaluate(
			(canvas: SVGSVGElement, [x, y]) => {
				const pxPerCm = 96 / 2.54
				const point = new DOMPoint(x * pxPerCm, -y * pxPerCm).matrixTransform(canvas.getScreenCTM())
				// the browser cuts off the fraction of a mouse position: almost 1 px can be enough to snap elsewhere
				return { x: Math.round(point.x), y: Math.round(point.y) }
			},
			[x, y]
		)
	}

	/** Moves the mouse to a point of the drawing, in cm */
	async move(x: number, y: number, steps = 1) {
		const point = await this.toScreen(x, y)
		await this.page.mouse.move(point.x, point.y, { steps })
	}

	/** Clicks at a point of the drawing, in cm */
	async click(x: number, y: number) {
		await this.move(x, y)
		await this.page.mouse.down()
		await this.page.mouse.up()
	}

	/** Drags with the left mouse button, in cm */
	async drag(from: [number, number], to: [number, number]) {
		await this.move(...from)
		await this.page.mouse.down()
		await this.move(...to, 4)
		await this.page.mouse.up()
	}

	/** A handle of the selected component, e.g. "turn" or "voltage bump" */
	handle = (name: string) => this.page.locator(`#marks > [data-handle="${name}"]`)

	/** Drags a handle by a distance in cm (y upwards) */
	async dragHandle(name: string, x: number, y: number) {
		const box = await this.handle(name).boundingBox()
		const scale = await this.page.locator("#canvas").evaluate((canvas: SVGSVGElement) => canvas.getScreenCTM().a)
		const pxPerCm = (scale * 96) / 2.54
		const [startX, startY] = [box.x + box.width / 2, box.y + box.height / 2]
		await this.page.mouse.move(startX, startY)
		await this.page.mouse.down()
		await this.page.mouse.move(startX + x * pxPerCm, startY - y * pxPerCm, { steps: 4 })
		await this.page.mouse.up()
	}

	async press(key: string) {
		await this.page.keyboard.press(key)
	}

	/** Places a component with its shortcut and stops placing, so it is selected afterwards */
	async place(shortcut: string, ...points: [number, number][]) {
		await this.press(shortcut)
		for (const [x, y] of points) {
			await this.click(x, y)
		}
		await this.press("Escape")
	}

	get library() {
		return this.page.getByRole("complementary", { name: "Library" })
	}

	/** The field of the library. Without a text in it, all components are there. */
	get search() {
		return this.page.getByRole("combobox", { name: "Search components" })
	}

	/** Starts to place something of the library. Only closed again, the canvas has the width that the tests expect. */
	async pick(title: string) {
		// the button closes it if it is open
		if (!(await this.library.isVisible())) await this.page.locator("#addComponentButton").click()
		await this.search.fill(title)
		await this.library.locator(`[data-entry][title="${title}"]`).first().click()
		const close = this.library.getByRole("button", { name: "Close the library" })
		if (await close.isVisible()) await close.click()
		await expect(this.library).toBeHidden()
	}

	/** The content of the export dialog after a click on one of the buttons that open it */
	private async exported(button: string) {
		await this.page.locator(button).click()
		const content = this.page.locator("#exportedContent")
		// the SVG is formatted before the dialog opens
		await content.waitFor()
		const text = await content.inputValue()
		await this.page.locator("#exportModal [aria-label=Close]").click()
		await this.dialogClosed("#exportModal")
		return text
	}

	/** A dialog can only be opened again when the last one is completely gone, with its backdrop */
	async dialogClosed(dialog: string) {
		await this.page.locator(dialog).waitFor({ state: "hidden" })
		await this.page.locator("[data-dialog-overlay]").waitFor({ state: "detached" })
	}

	save = () => this.exported("#saveButton")
	exportTikz = () => this.exported("#exportCircuiTikZButton")
	exportSvg = () => this.exported("#exportSVGButton")

	/**
	 * Like {@link save}, but about three times as fast: clicks from inside the page don't wait until the mouse could reach
	 * the buttons. For tests that look at the state or export often.
	 */
	state(button: "saveButton" | "exportCircuiTikZButton" | "exportSVGButton" = "saveButton") {
		return this.page.evaluate(async (button) => {
			const content = () => document.getElementById("exportedContent") as HTMLTextAreaElement
			const until = async (isOpen: boolean) => {
				const end = performance.now() + 5000
				while (Boolean(content()) !== isOpen) {
					if (performance.now() > end)
						throw new Error(`The export dialog doesn't ${isOpen ? "open" : "close"}`)
					await new Promise((resolve) => setTimeout(resolve))
				}
			}
			document.getElementById(button).click()
			await until(true)
			const text = content().value
			document.querySelector<HTMLElement>("#exportModal [aria-label=Close]").click()
			await until(false)
			return text
		}, button)
	}

	/** The components on the canvas, as they are saved */
	async components(): Promise<SavedComponent[]> {
		return JSON.parse(await this.state()).components
	}

	/** Pastes TikZ code or a save file into the import dialog. A report stays open if there is one. */
	async importText(text: string) {
		await this.press("Control+Shift+O")
		await this.page.locator("#pasteTextArea").fill(text)
		await this.page.locator("#loadJSONButton").click()
		await this.page.locator("#loadModal").waitFor({ state: "hidden" })
	}

	/**
	 * If the last import had something to report. The app opens the report 180 ms after it closes the import dialog. A
	 * longer timer in the same page always ends after that, also on a slow computer.
	 */
	async hasReport() {
		await this.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)))
		if (
			(await this.page.locator("#importReportModal, [data-dialog-overlay]").filter({ visible: true }).count()) ==
			0
		) {
			return false
		}
		await this.page.locator("#importReportModal").waitFor()
		return true
	}

	/** Deletes everything, to go on with an empty canvas. Much faster than loading the app again. */
	async clear() {
		await this.press("Control+a")
		await this.press("Delete")
		await this.press("Escape")
	}

	/** Shows the default part of the canvas */
	async resetView() {
		await this.page.locator("#resetViewButton").click()
	}

	/** Opens a tab of the panel. It stays open as long as the selected components have it. */
	async tab(name: "Component" | "Annotations" | "Layers") {
		await this.panel.getByRole("tab", { name }).click()
	}

	get panel() {
		return this.page.locator("#properties")
	}

	/** The input of a property in the open tab. The first one, if there are several. */
	property(label: string, element = "input") {
		return this.panel.locator(`${element}[aria-label="${label}"]`).first()
	}

	number = (label: string) => this.property(label, "input[type=number]")
	toggle = (label: string) => this.property(label, "button[role=switch]")

	/** The toggle button for "Mirror" or "Invert" */
	orientation = (name: string) => this.panel.getByRole("group", { name: "Orientation" }).getByText(name)

	/** Chooses an entry, which is in a list or one of a few buttons */
	async choose(label: string, entry: string, parent = this.panel) {
		const control = parent.locator(
			`[aria-haspopup=listbox][aria-label="${label}"], [role=radiogroup][aria-label="${label}"]`
		)
		if ((await control.first().getAttribute("role")) == "radiogroup") {
			await control.first().getByRole("radio", { name: entry, exact: true }).click()
		} else {
			await control.first().click()
			await this.page.getByRole("option", { name: entry, exact: true }).click()
		}
	}

	/** The button that shows the chosen entry and opens the list */
	list = (label: string, parent = this.panel) => parent.locator(`[aria-haspopup=listbox][aria-label="${label}"]`)

	/** Opens the dialog of the global defaults */
	async openDefaults() {
		await this.page.locator("#globalDefaultsButton").click()
		return this.page.locator("#globalDefaultsModal")
	}

	/** The button that shows a color and opens the popup */
	color(label: string) {
		return this.panel.locator(`button[aria-label^="${label}: "][aria-haspopup=dialog]`).first()
	}

	async pickColor(label: string, color: string) {
		await this.color(label).click()
		const popup = this.page.getByRole("dialog")
		await popup.locator("input[type=color]").fill(color)
		await this.press("Escape")
		await popup.waitFor({ state: "detached" })
	}

	/** Returns to the default of a property */
	async reset(label: string) {
		await this.button(`${label}: use the default`).click()
	}

	/** The formula of the label, in the tab for the annotations if it is switched on */
	get label() {
		return this.property("Label")
	}

	/** Shows a label with this formula */
	async setLabel(formula: string) {
		await this.tab("Annotations")
		const button = this.button("Label")
		if ((await button.getAttribute("aria-pressed")) == "false") await button.click()
		await this.fill(this.label, formula)
	}

	/** A button in the open tab, but not one in the list of layers, which are named like their components */
	button(name: string) {
		const outside = this.page.locator(":not(section[aria-label=Layers] li *)")
		return this.panel.getByRole("tabpanel").getByRole("button", { name, exact: true }).and(outside)
	}

	/** Changes a text or number in the panel, like someone who then goes on somewhere else */
	async fill(input: ReturnType<App["property"]>, value: string) {
		await input.fill(value)
		await input.blur()
	}

	/** The heading of the properties panel: the name of the selected component, or what is selected */
	/** The buttons over the canvas that turn, flip and delete */
	get selectionBar() {
		return this.page.getByRole("toolbar", { name: "Selection" })
	}

	get panelTitle() {
		return this.page.locator("#propertiesTitle")
	}
}

/** Collects the errors of all pages and keeps the pages away from the internet */
async function watch(context: BrowserContext, errors: string[]) {
	// tests must not be counted by the analytics of the website
	await context.route(
		(url) => url.hostname != "localhost",
		(route) => route.fulfill({ contentType: "text/javascript", body: "" })
	)
	context.on("weberror", (error) => errors.push(error.error().stack ?? String(error.error())))
	context.on("console", (message) => {
		if (message.type() == "error") errors.push(`Console: ${message.text()}`)
	})
}

export const test = base.extend<{ errors: string[]; app: App }>({
	// every test fails if the app reports an error, also if the test itself found nothing
	errors: [
		async ({ context }, use) => {
			const errors: string[] = []
			await watch(context, errors)
			// most tests need the whole width for the canvas
			await context.addInitScript(() => {
				// not on the empty page before it, which has no storage
				if (location.protocol !== "about:") localStorage.setItem("circuitikz-designer-library", "closed")
			})
			await use(errors)
			expect(errors, "errors in the console").toEqual([])
		},
		{ auto: true },
	],
	app: async ({ page, errors: _ }, use) => {
		const app = new App(page)
		await app.open()
		await use(app)
	},
})

export { expect }
