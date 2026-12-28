import { readFileSync, existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Engine } from "./tex/engine.ts"
import { installNatives } from "./tex/natives.ts"
import { installLoops } from "./tex/loops.ts"
import { PgfKeys } from "./pgf/pgfkeys.ts"
import { installPgfmath } from "./pgf/pgfmath.ts"
import { Pgf } from "./pgf/pgf.ts"
import { Shapes } from "./pgf/shapes.ts"
import { installLists } from "./pgf/lists.ts"
import { CTIKZ_DIR } from "./source.ts"

// Builds an engine with the CircuiTikZ definitions loaded (the concrete stage of the transpiler).

const here = dirname(fileURLToPath(import.meta.url))
if (!existsSync(CTIKZ_DIR)) throw new Error(`${CTIKZ_DIR} is missing, run "npm run ctikz:setup"`)

export const CTIKZ_FILES = [
	"pgfcirc.defines.tex",
	"pgfcircutils.tex",
	"pgfcircpath.tex",
	"pgfcircshapes.tex",
	"pgfcircmonopoles.tex",
	"pgfcircbipoles.tex",
	"pgfcirctripoles.tex",
	"pgfcircquadpoles.tex",
	"pgfcircmultipoles.tex",
]

/** The CircuiTikZ version and date from circuitikz.sty (\pgfcircversion). */
export interface CtikzVersion {
	version: string
	date: string
	/** the lines of the license header, e.g. "2018-2026 by Romano Giannetti" */
	copyright: string[]
}

export function ctikzVersion(): CtikzVersion {
	const sty = readFileSync(join(CTIKZ_DIR, "circuitikz.sty"), "utf8")
	const get = (cs: string) =>
		new RegExp(String.raw`\\def\\` + cs + String.raw`\{([^}]*)\}`).exec(sty)?.[1] ?? "unknown"
	const copyright = [...sty.matchAll(/^% Copyright (.+)$/gm)].map((m) => m[1].trim())
	if (!copyright.length) throw new Error("circuitikz.sty has no copyright lines")
	return { version: get("pgfcircversion"), date: get("pgfcircversiondate"), copyright }
}

export interface Loaded {
	e: Engine
	keys: PgfKeys
	pgf: Pgf
	shapes: Shapes
}

/** The balanced {…} group starting at text[i] (which is "{"); returns its content and end. */
function braced(text: string, i: number): [string, number] {
	let depth = 0
	for (let j = i; j < text.length; j++) {
		if (text[j] === "\\") j++
		else if (text[j] === "{") depth++
		else if (text[j] === "}" && --depth === 0) return [text.slice(i + 1, j), j + 1]
	}
	throw new Error("unbalanced braces in circuitikz.sty")
}

/**
 * The code of the package's default options (\ExecuteOptions in circuitikz.sty), such as
 * `cuteinductors` and `americanresistors`, without their \AtEndOfPackage wrapper.
 */
function packageDefaults(): string {
	const sty = readFileSync(join(CTIKZ_DIR, "circuitikz.sty"), "utf8").replace(/(^|[^\\])%.*$/gm, "$1")
	const list = /\\ExecuteOptions\{([^}]*)\}/.exec(sty)?.[1] ?? ""
	const out: string[] = []
	for (const name of list.split(",").map((x) => x.trim())) {
		const at = sty.indexOf(`\\DeclareOption{${name}}`)
		if (at < 0 || !name) continue
		let [body] = braced(sty, at + `\\DeclareOption{${name}}`.length)
		const wrapped = /^\s*\\AtEndOfPackage\s*(?=\{)/.exec(body)
		if (wrapped) body = braced(body, wrapped[0].length)[0]
		// a flag defined in the .sty itself (siunitx) is not known here: skip it
		out.push(`\\ctz@ifknown{${body.trim()}}`)
	}
	return out.join("\n")
}

export function load(files = CTIKZ_FILES): Loaded {
	const e = new Engine((name) => {
		if (name === "ctz-package-defaults") return packageDefaults()
		const n = name.endsWith(".tex") ? name : `${name}.tex`
		for (const p of [join(here, n), join(CTIKZ_DIR, n)]) if (existsSync(p)) return readFileSync(p, "utf8")
		return undefined
	})
	installNatives(e)
	installPgfmath(e)
	installLoops(e)
	const keys = new PgfKeys(e)
	e.loadFile("prelude.tex")
	const pgf = new Pgf(e)
	const shapes = new Shapes(e, pgf)
	for (const f of files) e.loadFile(f)
	if (files.includes("pgfcircutils.tex")) installLists(e)
	if (files.includes("pgfcircshapes.tex")) pgf.installLineScale()
	e.loadFile("ctz-package-defaults")
	return { e, keys, pgf, shapes }
}
