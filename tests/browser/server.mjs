// Serves the built app in dist/ for the browser tests: node tests/browser/server.mjs <port>
import { createServer } from "node:http"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"

const dist = fileURLToPath(new URL("../../dist/", import.meta.url))
if (!existsSync(join(dist, "index.html"))) {
	console.error("There is no build in dist/, run `npm run build` first.")
	process.exit(1)
}

const types = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".svg": "image/svg+xml",
	".json": "application/json",
	".webmanifest": "application/manifest+json",
	".woff": "font/woff",
	".woff2": "font/woff2",
}

createServer(async (request, response) => {
	const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname)
	try {
		// normalize: a path can't leave dist/
		const file = join(dist, normalize(path == "/" ? "/index.html" : path))
		const content = await readFile(file)
		response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(content)
	} catch {
		response.writeHead(404).end()
	}
}).listen(Number(process.argv[2]), "localhost")
