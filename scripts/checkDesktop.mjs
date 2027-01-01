#!/usr/bin/env node
// Checks that the packaged desktop app starts: waits until the page has loaded and the symbol library is filled.
// On macOS it also verifies the code signature, because starting the app from here doesn't (see below).
//
//   node scripts/checkDesktop.mjs                the portable zip in out/make (after npm run make), as users download it
//   node scripts/checkDesktop.mjs <zip|folder>   another zip or an app that is already unpacked
//
// The page is read through Chromium's remote debugging port, so the released files need no code for this check.

import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
// it takes a few seconds, the rest is for slow CI machines
const TIMEOUT = 60_000
// Only the symbols of the group that is open at the start count. They are in the page if the library is closed, too.
const MIN_LIBRARY_ENTRIES = 10

const EXECUTABLE = {
	linux: "circuitikz-designer",
	win32: "circuitikz-designer.exe",
	darwin: path.join("CircuiTikZ-Designer.app", "Contents", "MacOS", "circuitikz-designer"),
}[process.platform]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function findZip() {
	const dir = path.join(root, "out/make/zip", process.platform)
	const zips = existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((file) => file.endsWith(".zip")) : []
	if (zips.length !== 1)
		throw new Error(`Expected one zip in ${dir}, found ${zips.length}. Run "npm run make" first.`)
	return path.join(dir, zips[0])
}

function unpack(zip, target) {
	// the system's own tools; ditto also keeps the symbolic links and permissions of the macOS app
	const [command, ...args] = {
		linux: ["unzip", "-q", zip, "-d", target],
		win32: [path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), "-xf", zip, "-C", target],
		darwin: ["ditto", "-x", "-k", zip, target],
	}[process.platform]
	execFileSync(command, args, { stdio: "inherit" })
}

// the executable is in the folder itself or in its only subfolder, depending on the platform's zip
function findExecutable(folder) {
	const candidates = [folder, ...readdirSync(folder).map((name) => path.join(folder, name))]
	const found = candidates.map((dir) => path.join(dir, EXECUTABLE)).find((file) => existsSync(file))
	if (!found) throw new Error(`${EXECUTABLE} not found in ${folder}`)
	return found
}

function freePort() {
	return new Promise((resolve, reject) => {
		const server = createServer()
		server.once("error", reject)
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address()
			server.close(() => resolve(port))
		})
	})
}

/** Evaluates an expression in the page. */
function evaluate(debuggerUrl, expression) {
	return new Promise((resolve, reject) => {
		const socket = new WebSocket(debuggerUrl)
		const timer = setTimeout(() => finish(reject, new Error("The page doesn't answer")), 10_000)
		const finish = (callback, value) => {
			clearTimeout(timer)
			socket.close()
			callback(value)
		}
		socket.onerror = () => finish(reject, new Error("No connection to the page"))
		socket.onopen = () =>
			socket.send(
				JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } })
			)
		socket.onmessage = ({ data }) => {
			const { result, error } = JSON.parse(data)
			if (error || result.exceptionDetails)
				finish(reject, new Error(JSON.stringify(error ?? result.exceptionDetails)))
			else finish(resolve, result.result.value)
		}
	})
}

async function checkStart(executable, profile) {
	const port = await freePort()
	const app = spawn(executable, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`], {
		stdio: ["ignore", "pipe", "pipe"],
	})
	let output = ""
	let exit
	app.stdout.on("data", (data) => (output += data))
	app.stderr.on("data", (data) => (output += data))
	app.on("error", (error) => (exit = error.message))
	app.on("exit", (code, signal) => (exit ??= `exit code ${code ?? signal}`))

	let state = "no window"
	try {
		for (const end = Date.now() + TIMEOUT; Date.now() < end; await sleep(500)) {
			if (exit !== undefined) throw new Error(`The app has quit (${exit})`)
			try {
				const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
				const page = pages.find(({ type }) => type === "page")
				if (!page) continue
				const { loading, entries } = await evaluate(
					page.webSocketDebuggerUrl,
					`({
						loading: !document.getElementById("loadingSpinner")?.classList.contains("d-none"),
						entries: document.querySelectorAll('#library [data-entry^="path:"]').length,
					})`
				)
				state = `${page.url}, ${loading ? "still loading" : "loaded"}, ${entries} library entries`
				if (!loading && entries >= MIN_LIBRARY_ENTRIES) return state
			} catch (error) {
				// normal while the app is starting, shown if it never gets ready
				state = error.cause?.message ?? error.message
			}
		}
		throw new Error(`The app isn't ready after ${TIMEOUT / 1000} s: ${state}`)
	} catch (error) {
		// Chromium can log a lot, the cause is usually at the start
		if (output) console.error(`Output of the app:\n${output.split("\n").slice(0, 30).join("\n")}`)
		throw error
	} finally {
		if (exit === undefined) {
			const stopped = new Promise((resolve) => app.once("exit", resolve))
			app.kill()
			await Promise.race([stopped, sleep(5000)])
			if (exit === undefined) app.kill("SIGKILL")
		}
	}
}

const temp = mkdtempSync(path.join(tmpdir(), "ctd-check-"))
let failed = false
try {
	const source = path.resolve(process.argv[2] ?? findZip())
	let folder = source
	if (statSync(source).isFile()) {
		folder = path.join(temp, "app")
		mkdirSync(folder)
		unpack(source, folder)
	}
	const executable = findExecutable(folder)

	if (process.platform === "darwin") {
		// macOS only checks the whole signature of downloaded apps ("is damaged and can't be opened"),
		// an app with a broken one still starts here
		const bundle = path.resolve(executable, "../../..")
		execFileSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", bundle], { stdio: "inherit" })
	}

	console.log(`${path.relative(root, source)} starts: ${await checkStart(executable, path.join(temp, "profile"))}`)
} catch (error) {
	console.error(`::error::${error.message}`)
	failed = true
} finally {
	try {
		rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
	} catch {
		// Windows can keep files of the closed app locked for a while, the folder is temporary anyway
	}
}
process.exit(failed ? 1 : 0)
