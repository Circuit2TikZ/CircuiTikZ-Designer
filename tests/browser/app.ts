import { expect, test as base, type BrowserContext, type Page } from "@playwright/test"

/** What the tests read of a component in a save file */
export type SavedComponent = {
	type: string
	id?: string
	points?: { x: number; y: number }[]
	position?: { x: number; y: number }
	[field: string]: unknown
}

/** A save file as an object, `version` 2 is the current format */
export const saveFile = (...components: object[]) => JSON.stringify({ version: 2, settings: {}, components })

/** Drives one browser tab with the app through its interface */
export class App {
	constructor(readonly page: Page) {}

	async open(url = "/") {
		await this.page.goto(url)
		await expect(this.page.locator("#loadingSpinner")).toBeHidden()
	}

	/** Moves the mouse to a point of the drawing, in cm like in TikZ (y upwards) */
	async move(x: number, y: number, steps = 1) {
		const [screenX, screenY] = await this.page.locator("#canvas").evaluate(
			(canvas: SVGSVGElement, [x, y]) => {
				const pxPerCm = 96 / 2.54
				const point = new DOMPoint(x * pxPerCm, -y * pxPerCm).matrixTransform(canvas.getScreenCTM())
				return [point.x, point.y]
			},
			[x, y]
		)
		await this.page.mouse.move(screenX, screenY, { steps })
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

	/** The content of the export dialog after a click on one of the buttons that open it */
	private async exported(button: string) {
		await this.page.locator(button).click()
		const content = this.page.locator("#exportedContent")
		// the SVG is formatted before the dialog opens
		await expect(content).toBeVisible()
		const text = await content.inputValue()
		await this.page.locator("#exportModal .btn-close").click()
		await expect(this.page.locator("#exportModal")).toBeHidden()
		return text
	}

	save = () => this.exported("#saveButton")
	exportTikz = () => this.exported("#exportCircuiTikZButton")
	exportSvg = () => this.exported("#exportSVGButton")

	/** The components on the canvas, as they are saved */
	async components(): Promise<SavedComponent[]> {
		return JSON.parse(await this.save()).components
	}

	/** Pastes TikZ code or a save file into the import dialog. A report stays open if there is one. */
	async importText(text: string) {
		await this.press("Control+Shift+O")
		await this.page.locator("#pasteTextArea").fill(text)
		await this.page.locator("#loadJSONButton").click()
		await expect(this.page.locator("#loadModal")).toBeHidden()
	}

	/** Shows the default part of the canvas. The button is hidden while something is selected. */
	async resetView() {
		await this.page.locator("#resetViewButton").evaluate((button: HTMLElement) => button.click())
	}

	/** The input of a property by the text beside it. The first one, if there are several, e.g. of the stroke color. */
	property(label: string, input = "input, select") {
		const row = this.page.locator("#propertiesEntries .input-group", {
			// options of symbols have "(default)" behind their name
			has: this.page.locator(".input-group-text", {
				hasText: new RegExp(`^\\s*${label.replace(/\W/g, "\\$&")}\\s*(\\(default\\))?\\s*$`),
			}),
		})
		return row.first().locator(input).last()
	}

	/** The formula of the label */
	get label() {
		return this.property("$", "input")
	}

	/** A button of the properties panel */
	button(name: string) {
		return this.page
			.locator("#propertiesEntries button")
			.filter({ has: this.page.getByText(name, { exact: true }) })
	}

	/** Changes a text or number in the panel, like someone who then goes on somewhere else */
	async fill(input: ReturnType<App["property"]>, value: string) {
		await input.fill(value)
		await input.blur()
	}

	/** The heading of the properties panel: the name of the selected component, or "General settings" */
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
