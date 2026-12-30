// usage (Node 24): [ONLY=regex] [TOP=n] node --experimental-transform-types --import ../../tests/import/register.mjs dev/importanchors.ts
// Compares the positions which the app's TikZ import (src/scripts/import/tikzTransformer.ts) finds for `(N.anchor)`
// with LaTeX: all nodes, with each option and some numbers on their own, upright and turned; the pins of the app, the compass points and
// `center`. The components come from tests/import/internal-stub.mjs.
import type { LibraryNumber } from "../../../src/scripts/ctikz/library.ts"
import { documentOptions, effectiveParams } from "../../../src/scripts/ctikz/nodeDrawing.ts"
import { numberOptions } from "../../../src/scripts/ctikz/optionSwitches.ts"
import { PX } from "../../../src/scripts/ctikz/svg.ts"
import { runOracle, type Case } from "../src/oracle.ts"
import { numberCases } from "./numbercases.ts"

// not literals: tsc would check the app's code with the settings of this tool
const [transformer, stub] = ["src/scripts/import/tikzTransformer.ts", "tests/import/internal-stub.mjs"]
const { transformTikz } = (await import(`../../../${transformer}`)) as { transformTikz(source: string): Result }
const { MainController } = (await import(`../../../${stub}`)) as {
	MainController: { instance: { symbols: ImportSymbol[] } }
}
interface Result {
	components: { type: string; id?: string; position?: Point; options?: string[]; points?: Point[] }[]
	diagnostics: { message: string; code?: string }[]
}
type Point = { x: number; y: number }
interface Option {
	name: string
}
interface ImportSymbol {
	tikzName: string
	isNodeSymbol: boolean
	possibleOptions: Option[]
	possibleEnumOptions: { options: Option[] }[]
	possibleNumbers: LibraryNumber[]
	pinNames(options: Option[], params: Record<string, unknown>): string[]
}

const COMPASS = ["north", "south", "east", "west", "north east", "north west", "south east", "south west"]
const TURNS = ["", "rotate=90", "rotate=30, xscale=-1.5, yscale=1.5"]
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : undefined

const cases: (Case & { label: string; pins: string[]; hasOption: boolean; turned: boolean })[] = []
for (const symbol of MainController.instance.symbols) {
	if (!symbol.isNodeSymbol || (only && !only.test(symbol.tikzName))) continue
	const single = [...symbol.possibleOptions, ...symbol.possibleEnumOptions.flatMap((e) => e.options)]
	const numbers = numberCases(symbol.possibleNumbers).map((values) =>
		numberOptions(symbol.possibleNumbers, values, true).map((name) => ({ name }))
	)
	for (const options of [[], ...numbers, ...single.map((o) => [o])]) {
		const written = options.map((o) => o.name)
		const pins = symbol.pinNames(options, effectiveParams("node", symbol.tikzName, written))
		for (const turn of TURNS) {
			const keys = [symbol.tikzName, ...options.map((o) => o.name), turn]
			const label = keys.filter(Boolean).join(", ")
			cases.push({
				shape: "",
				params: {},
				code: `\\ctikzset{${documentOptions.package}}\\node[${label}] (n) at (0,0) {};`,
				anchors: [...new Set([...pins, ...COMPASS, "center"])],
				label,
				pins,
				hasOption: options.length > 0,
				turned: turn !== "",
			})
		}
	}
}

/** The position of an anchor in the import, in px with y down, or why there is none */
function imported(label: string, anchor: string): Point | string {
	// the node is at the origin, so the start of the wire is the anchor
	const result = transformTikz(`\\node[${label}] (n) at (0,0) {};\n\\draw (n.${anchor}) -- (50,50);`)
	const problem = result.diagnostics.find((d) => d.code === "transform-unknown-anchor")
	if (problem) return "unknown anchor"
	return result.components.find((c) => c.type === "wire")?.points?.[0] ?? "no wire"
}

interface Group {
	count: number
	good: number
	fails: { distance: number; text: string }[]
}
const groups = new Map<string, Group>()
const errors: string[] = []
runOracle(cases).forEach((trace, i) => {
	const c = cases[i]
	if (trace.error) errors.push(`${c.label}: ${trace.error}`)
	for (const anchor of c.anchors!) {
		const expected = trace.anchors.get(anchor)
		if (!expected) continue
		const kind =
			c.pins.includes(anchor) ? "pins"
			: anchor === "center" ? "center"
			: "compass points"
		const name = `${kind}, ${c.hasOption ? "one option" : "no option"}, ${c.turned ? "turned" : "upright"}`
		let group = groups.get(name)
		if (!group) groups.set(name, (group = { count: 0, good: 0, fails: [] }))
		group.count++
		const mine = imported(c.label, anchor)
		const [x, y] = [expected.x * PX, -expected.y * PX]
		const distance = typeof mine === "string" ? Infinity : Math.hypot(mine.x - x, mine.y - y)
		if (distance < 0.02) group.good++
		else {
			const found = typeof mine === "string" ? mine : `${mine.x.toFixed(2)},${mine.y.toFixed(2)}`
			group.fails.push({
				distance,
				text: `${c.label}: (n.${anchor}) ${found}, LaTeX ${x.toFixed(2)},${y.toFixed(2)}`,
			})
		}
	}
})
for (const [name, g] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
	const unknown = g.fails.filter((f) => f.distance === Infinity).length
	const far = g.fails.filter((f) => f.distance > 1).length - unknown
	const worst = Math.max(0, ...g.fails.map((f) => f.distance).filter(Number.isFinite))
	console.log(
		`${name}: ${g.good}/${g.count} match LaTeX, ${unknown} not found, ${far} off by > 1 px (max ${worst.toFixed(2)})`
	)
	g.fails.sort((a, b) => b.distance - a.distance)
	for (const f of g.fails.slice(0, Number(process.env.TOP ?? 4))) console.log(`    ${f.text}`)
}
for (const e of errors) console.log(`LaTeX error: ${e}`)
