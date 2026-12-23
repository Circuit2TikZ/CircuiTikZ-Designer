import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CTIKZ_DIR } from "./source.ts"
import type { TypesetText } from "../../../src/scripts/ctikz/texts.ts"

// Typesets the texts of the symbols with LaTeX at build time: their boxes, and their glyphs as outlines (with
// dvisvgm), so the app draws the text exactly as LaTeX does and without a font.

const PREAMBLE = String.raw`\documentclass{article}
\usepackage[european]{circuitikz}
\makeatletter
\newwrite\ctz@sizes
\immediate\openout\ctz@sizes=\jobname.sizes
% each text on its own page, its baseline starting at (10pt, 100pt)
\def\ctz@text#1{%
  \setbox0=\hbox{#1}%
  \immediate\write\ctz@sizes{\the\wd0 \space\the\ht0 \space\the\dp0}%
  \shipout\vbox to 200pt{\offinterlineskip\vbox to 100pt{\vss\hbox{\kern10pt\vrule width 0pt\copy0}\kern-\dp0}\vss}}
\begin{document}
`

/** Compact path data: 3 decimals (in pt) are far below a pixel. */
const round = (x: number) => String(Number(x.toFixed(3)))

/** SVG path data with absolute or relative commands as absolute M, L, C, Q and Z, mapped by f. */
function mapPath(d: string, f: (x: number, y: number) => [number, number]): string {
	const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? []
	let out = ""
	let i = 0
	let [x, y, sx, sy] = [0, 0, 0, 0]
	let command = ""
	/** the last control point, for S and T */
	let control: [number, number] | undefined
	const next = () => Number(tokens[i++])
	while (i < tokens.length) {
		if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++]
		const c = command.toUpperCase()
		const [ox, oy] = command === c ? [0, 0] : [x, y]
		const put = (letter: string, points: [number, number][]) => {
			out += letter + points.map(([u, v]) => f(u, v).map(round).join(" ")).join(" ")
			;[x, y] = points[points.length - 1]
		}
		const point = (): [number, number] => [ox + next(), oy + next()]
		if (c === "Z") {
			out += "Z"
			;[x, y] = [sx, sy]
		} else if (c === "M") {
			put("M", [point()])
			;[sx, sy] = [x, y]
			// further pairs are lines
			command = command === "M" ? "L" : "l"
		} else if (c === "L") put("L", [point()])
		else if (c === "H") put("L", [[ox + next(), y]])
		else if (c === "V") put("L", [[x, oy + next()]])
		else if (c === "C" || c === "S") {
			const first: [number, number] =
				c === "C" ? point()
				: control ? [2 * x - control[0], 2 * y - control[1]]
				: [x, y]
			const second = point()
			put("C", [first, second, point()])
			control = second
			continue
		} else if (c === "Q" || c === "T") {
			const q: [number, number] =
				c === "Q" ? point()
				: control ? [2 * x - control[0], 2 * y - control[1]]
				: [x, y]
			put("Q", [q, point()])
			control = q
			continue
		} else throw new Error(`path command ${command}`)
		control = undefined
	}
	return out
}

/** Typesets LaTeX code in boxes, as \pgftext does. */
export function typeset(texts: string[]): Record<string, TypesetText> {
	if (!texts.length) return {}
	const dir = mkdtempSync(join(tmpdir(), "ctikz-typeset-"))
	const run = (command: string, args: string[]) =>
		execFileSync(command, args, {
			cwd: dir,
			env: { ...process.env, TEXINPUTS: `${CTIKZ_DIR}//:` },
			stdio: "pipe",
			maxBuffer: 1 << 28,
		}).toString()
	try {
		// the first page measures dvisvgm's unit
		const pages = [String.raw`\vrule width 100pt height 10pt`, ...texts]
		const body = pages.map((t) => `\\ctz@text{${t}}`).join("\n")
		writeFileSync(join(dir, "texts.tex"), `${PREAMBLE}${body}\n\\end{document}\n`)
		run("latex", ["-interaction=nonstopmode", "-halt-on-error", "texts.tex"])
		const sizes = readFileSync(join(dir, "texts.sizes"), "utf8")
			.trim()
			.split("\n")
			.map((l) => l.split(/\s+/).map((x) => parseFloat(x)))
		if (sizes.length !== pages.length) throw new Error(`typeset: ${sizes.length} of ${pages.length} texts`)
		// outlines without <use>, one file per page
		run("dvisvgm", [
			"--no-fonts=1",
			"--page=1-",
			"--bbox=none",
			"--precision=5",
			"--output=page-%p.svg",
			"--verbosity=1",
			"texts.dvi",
		])
		const digits = String(pages.length).length
		const read = (i: number) => readFileSync(join(dir, `page-${String(i + 1).padStart(digits, "0")}.svg`), "utf8")
		const rule = /<rect [^>]*width='([\d.]+)'/.exec(read(0))
		if (!rule) throw new Error("typeset: no rule on the first page")
		const unit = 100 / Number(rule[1])
		const out: Record<string, TypesetText> = {}
		texts.forEach((text, i) => {
			const [w, h, d] = sizes[i + 1]
			const local = (x: number, y: number): [number, number] => [x * unit - 10, y * unit - 100]
			let path = ""
			for (const [, name, attrs] of read(i + 1).matchAll(/<(path|rect|use|text|image)\b([^>]*)>/g)) {
				const attr = (n: string) => new RegExp(`\\b${n}='([^']*)'`).exec(attrs)?.[1]
				if (attr("transform")) throw new Error(`typeset: transformed ${name} in ${text}`)
				if (name === "path") path += mapPath(attr("d")!, local)
				else if (name === "rect") {
					const [x, y, rw, rh] = ["x", "y", "width", "height"].map((n) => Number(attr(n)))
					path += mapPath(`M${x} ${y}h${rw}v${rh}h${-rw}Z`, local)
				} else throw new Error(`typeset: <${name}> in ${text}`)
			}
			out[text] = { w, h, d, path }
		})
		return out
	} finally {
		rmSync(dir, { recursive: true })
	}
}
