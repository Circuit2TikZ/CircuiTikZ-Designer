import { readFileSync } from "node:fs"
import { join } from "node:path"

// The CircuiTikZ release which is transpiled. setup.ts installs it, other TeX documents are not affected.

const root = join(import.meta.dirname, "..")

/** `checksum` is the one of the files in tex/ (see setup.ts), `manualChecksum` the SHA-256 of the manual. */
export const RELEASE = JSON.parse(readFileSync(join(root, "circuitikz.json"), "utf8")) as {
	version: string
	checksum: string
	manualChecksum: string
}
/** The files in tex/ of the release */
export const CTIKZ_DIR = join(root, ".circuitikz", RELEASE.version)
/** The source of the component list. Not in CTIKZ_DIR, which is in TeX's search path. */
export const MANUAL_FILE = join(root, ".circuitikz", `${RELEASE.version}-manual`, "circuitikzmanual.tex")
