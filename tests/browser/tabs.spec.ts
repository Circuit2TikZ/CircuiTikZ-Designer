import type { BrowserContext } from "@playwright/test"
import { App, expect, test } from "./app"

const openTab = async (context: BrowserContext, url = "/") => {
	const app = new App(await context.newPage())
	await app.open(url)
	return app
}

test("every browser tab has its own circuit", async ({ app, context }) => {
	await app.place("r", [2, 5], [4, 5])
	const other = await openTab(context)
	expect(await other.components()).toEqual([])
	await other.place("c", [2, 5], [4, 5])

	await app.open()
	await other.open()
	await expect.poll(async () => (await app.components()).map(({ id }) => id)).toEqual(["american resistor"])
	await expect.poll(async () => (await other.components()).map(({ id }) => id)).toEqual(["capacitor"])
})

test("the circuit of a closed tab comes back", async ({ app, context }) => {
	await app.place("r", [2, 5], [4, 5])
	const other = await openTab(context)
	await app.page.close({ runBeforeUnload: true })
	await expect.poll(() => app.page.isClosed()).toBe(true)
	const again = await openTab(context)
	await expect.poll(async () => (await again.components()).map(({ id }) => id)).toEqual(["american resistor"])
	expect(await other.components()).toEqual([])
})

test("the tab management lists, opens and deletes circuits", async ({ app, context }) => {
	await app.place("r", [2, 5], [4, 5])
	const other = await openTab(context)
	await other.place("c", [2, 5], [4, 5])
	await other.place("c", [2, 3], [4, 3])
	await other.page.close({ runBeforeUnload: true })
	await expect.poll(() => other.page.isClosed()).toBe(true)

	const rows = app.page.locator("#tabManagementTableBody tr")
	const open = () => app.page.locator('[data-bs-target="#tabManagementModal"]').click()
	await open()
	await expect(rows.nth(0)).toContainText("This tab")
	await expect(rows.nth(1).locator("td").nth(1)).toHaveText("2")
	const opening = context.waitForEvent("page")
	await rows.nth(1).getByRole("button", { name: "Open", exact: true }).click()
	const reopened = new App(await opening)
	await expect(reopened.page.locator("#loadingSpinner")).toBeHidden()
	await expect.poll(async () => (await reopened.components()).length).toBe(2)
	await expect(rows.nth(1)).toContainText("Highlight tab")

	await reopened.page.close({ runBeforeUnload: true })
	await rows.nth(1).getByRole("button", { name: "delete" }).click()
	// the circuit of this tab and the button for a new one
	await expect(rows).toHaveCount(2)
})

test("a circuit of a newer version is not touched", async ({ app, context, errors: _ }) => {
	await app.place("r", [2, 5], [4, 5])
	await app.page.goto("about:blank")
	const other = await context.newPage()
	// before the app starts
	await other.goto("/manifest.webmanifest")
	const change = (version?: number) =>
		other.evaluate(
			(version) =>
				new Promise<number>((resolve) => {
					indexedDB.open("circuitikz-designer-db", 1).onsuccess = (event) => {
						const db = (event.target as IDBOpenDBRequest).result
						const store = db.transaction("tabs", "readwrite").objectStore("tabs")
						store.get(0).onsuccess = (event) => {
							const tab = (event.target as IDBRequest).result
							if (version) store.put({ ...tab, open: "false", data: { ...tab.data, version } })
							db.close()
							resolve(tab.data.version)
						}
					}
				}),
			version
		)
	await change(99)
	const next = await openTab(context)
	expect(await next.components()).toEqual([])
	await next.place("c", [2, 5], [4, 5])
	await next.page.close({ runBeforeUnload: true })
	expect(await change()).toBe(99)
})
