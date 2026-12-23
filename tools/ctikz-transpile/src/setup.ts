// usage: node src/setup.ts (npm run ctikz:setup)
// Downloads the CircuiTikZ release of circuitikz.json into .circuitikz/. Needs `tar`, which Windows has, too.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { CTIKZ_DIR, MANUAL_FILE, RELEASE } from "./source.ts"

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest()
const filesIn = (directory: string) =>
	readdirSync(directory, { withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => entry.name)
		.sort()

/** The names and contents of all files in a folder */
function directoryChecksum(directory: string): string {
	const checksum = createHash("sha256")
	for (const name of filesIn(directory)) {
		checksum.update(`${name}\0`).update(sha256(readFileSync(join(directory, name))))
	}
	return checksum.digest("hex")
}

/** Throws if the files are not the expected ones */
function check(directory: string, manual: string) {
	const found = {
		checksum: directoryChecksum(directory),
		manualChecksum: sha256(readFileSync(manual)).toString("hex"),
	}
	// all at once, so both can be copied after a change of the version
	const keys = ["checksum", "manualChecksum"] as const
	if (keys.some((key) => found[key] !== RELEASE[key])) {
		const list = (checksums: typeof found) => keys.map((key) => `\n\t"${key}": "${checksums[key]}"`).join(",")
		throw new Error(
			`Wrong checksums in circuitikz.json or wrong files.\nexpected:${list(RELEASE)}\nfound:${list(found)}`
		)
	}
}

function isInstalled(): boolean {
	if (!existsSync(CTIKZ_DIR) || !existsSync(MANUAL_FILE)) return false
	try {
		check(CTIKZ_DIR, MANUAL_FILE)
		return true
	} catch {
		return false
	}
}

async function install() {
	const url = `https://github.com/circuitikz/circuitikz/archive/refs/tags/v${RELEASE.version}.tar.gz`
	console.log(`Downloading ${url}`)
	const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
	if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`)

	const parent = dirname(CTIKZ_DIR)
	mkdirSync(parent, { recursive: true })
	const temp = mkdtempSync(join(parent, "temp-"))
	try {
		writeFileSync(join(temp, "release.tar.gz"), Buffer.from(await response.arrayBuffer()))
		const folder = `circuitikz-${RELEASE.version}`
		const members = [`${folder}/tex`, `${folder}/doc/circuitikzmanual.tex`]
		execFileSync("tar", ["-xzf", "release.tar.gz", ...members], { cwd: temp })
		const [tex, manual] = members.map((member) => join(temp, member))
		check(tex, manual)

		rmSync(CTIKZ_DIR, { recursive: true, force: true })
		mkdirSync(CTIKZ_DIR)
		for (const name of filesIn(tex)) copyFileSync(join(tex, name), join(CTIKZ_DIR, name))
		mkdirSync(dirname(MANUAL_FILE), { recursive: true })
		copyFileSync(manual, MANUAL_FILE)
	} finally {
		rmSync(temp, { recursive: true, force: true })
	}
	console.log(`Installed CircuiTikZ ${RELEASE.version} in ${CTIKZ_DIR}`)
}

if (isInstalled()) console.log(`CircuiTikZ ${RELEASE.version} is already installed in ${CTIKZ_DIR}`)
else await install()
