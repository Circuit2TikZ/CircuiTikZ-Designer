import { defineConfig, devices } from "@playwright/test"

const port = 4173

// The browser tests drive the built app in dist/ through its interface. `npm run test:browser` builds it first,
// `npx playwright test` uses the last build.
export default defineConfig({
	testDir: "tests/browser",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	// by default only half of the cores
	workers: process.env.CI ? "100%" : undefined,
	// a test that only passes sometimes has to be fixed, not repeated
	retries: 0,
	reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
	use: {
		...devices["Desktop Chrome"],
		baseURL: `http://localhost:${port}`,
		// Bootstrap skips its animations then
		contextOptions: { reducedMotion: "reduce" },
		trace: "retain-on-failure",
		// fails with the name of the element instead of the timeout of the whole test
		actionTimeout: 5000,
	},
	webServer: {
		command: `node tests/browser/server.mjs ${port}`,
		port,
		// a server that is already running could be another app
		reuseExistingServer: false,
	},
})
