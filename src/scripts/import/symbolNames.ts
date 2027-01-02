import { LIBRARY } from "../../generated/ctikz/library.ts"
import { OPTIONS } from "../../generated/ctikz/options.ts"

/** The components that have a symbol for each style */
export type StyleFamily =
	"resistor" | "inductor" | "diode" | "voltage source" | "current source" | "logic port" | "surge arrester"

/** CircuiTikZ's styles without any package option */
const DEFAULT_STYLES: Record<StyleFamily, string> = {
	"resistor": "american",
	"inductor": "cute",
	"diode": "empty",
	"voltage source": "european",
	"current source": "european",
	"logic port": "american",
	"surge arrester": "european",
}

/** The names whose component depends on a style, which stands for the @, with their short names */
const STYLED: [family: StyleFamily, component: string, shortNames?: string[]][] = [
	["resistor", "@ resistor", ["R"]],
	["resistor", "variable @ resistor", ["vR"]],
	["resistor", "@ resistive sensor", ["sR"]],
	["resistor", "@ light dependent resistor", ["ldR"]],
	["resistor", "@ potentiometer", ["pR"]],
	["inductor", "@ inductor", ["L"]],
	["inductor", "variable @ inductor", ["vL"]],
	["inductor", "@ inductive sensor", ["sL"]],
	["voltage source", "@ voltage source", ["V", "vsource"]],
	["voltage source", "@ controlled voltage source", ["cV", "cvsource", "controlled vsource"]],
	["current source", "@ current source", ["I", "isource"]],
	// like in CircuiTikZ, not the style of the currents
	["voltage source", "@ controlled current source", ["cI", "cisource", "controlled isource"]],
	["diode", "@ diode", ["D"]],
	["diode", "@ Zener diode", ["zD"]],
	["diode", "@ ZZener diode", ["zzD"]],
	["diode", "@ Schottky diode", ["sD"]],
	["diode", "@ tunnel diode", ["tD"]],
	["diode", "@ led", ["leD"]],
	["diode", "@ photodiode", ["pD"]],
	["diode", "@ laser diode", ["lasD"]],
	["diode", "@ varcap", ["VC"]],
	["diode", "@ TVS diode", ["tvsD"]],
	["diode", "@ Shockley diode", ["shD"]],
	["diode", "@ bidirectionaldiode", ["biD"]],
	["diode", "@ thyristor", ["Ty"]],
	["diode", "@ put", ["PUT"]],
	["diode", "@ gto", ["GTO"]],
	["diode", "@ gtobar", ["GTOb"]],
	["diode", "@ agtobar", ["aGTOb"]],
	["diode", "@ igct", ["IGCT"]],
	["diode", "@ triac", ["Tr"]],
	["surge arrester", "@ gas filled surge arrester", ["gf surge arrester"]],
	...["and", "or", "not", "nand", "nor", "xor", "xnor", "buffer"].map((gate): (typeof STYLED)[number] => [
		"logic port",
		`@ ${gate} port`,
	]),
]

/** Names which CircuiTikZ doesn't have, but earlier versions of the import took */
const OTHER_NAMES: Record<string, string> = { sw: "cute switch" }

/** Supplies with the same symbol, their value is the text: `vdd=5V` */
const SUPPLIES: Record<string, string> = { vdd: "vcc", vss: "vee" }

const styled = new Map<string, [StyleFamily, string]>()
for (const [family, component, shortNames = []] of STYLED) {
	for (const name of [component.replace("@ ", ""), ...shortNames]) styled.set(name, [family, component])
}

const ids = new Set(LIBRARY.map(({ id }) => id))
const handler = (name: string) => OPTIONS.handlers[`/tikz/${name}`]

/** The components by what their names do, and by their shape */
const byHandler = new Map<string, string>()
const byShape = new Map<string, string>()
for (const { id, type } of LIBRARY) {
	const own = handler(id)
	const shape = type === "path" ? own?.path : id
	if (type === "path" && own) byHandler.set(JSON.stringify(own), id)
	if (shape && !byShape.has(shape)) byShape.set(shape, id)
}

/** The direction in a name such as `V<` or `cI_>`, an old way to write `V, v<=` or `cI, i_>=` */
const DIRECTION = /^(c?[VI])([<>^_]{1,2})$/

/**
 * The library component of a name of CircuiTikZ, e.g. "american resistor" for `R` or "ecapacitor" for `eC`. Undefined if
 * there is none. Upper and lower case differ: `vC` is a variable capacitor, `VC` a varicap.
 *
 * @param styles the ones that the source chose
 */
export function componentOfName(name: string, styles: Partial<Record<StyleFamily, string>> = {}): string | undefined {
	if (ids.has(name)) return name
	let wanted = OTHER_NAMES[name] ?? SUPPLIES[name] ?? name
	const [family, component] = styled.get(DIRECTION.exec(name)?.[1] ?? name) ?? []
	if (family) wanted = component.replace("@", styles[family] ?? DEFAULT_STYLES[family])
	// only the IEEE style has Schmitt gates of its own
	if (/^(inv)?schmitt port$/.test(name) && styles["logic port"] === "ieeestd") wanted = `ieeestd ${name}`
	if (ids.has(wanted)) return wanted
	const own = handler(wanted)
	if (!own) return undefined
	const shape = own.path ?? own.tikz?.find((key) => key.startsWith("/tikz/shape="))?.slice("/tikz/shape=".length)
	return byHandler.get(JSON.stringify(own)) ?? (shape && byShape.get(shape))
}

/**
 * What the value of a name sets, e.g. "v" for `V=5` and "i<" for `I<=2`: CircuiTikZ writes the value of a source as its
 * voltage or current. "l" for the others.
 */
export function annotationOfName(name: string): string {
	const [, source, direction] = DIRECTION.exec(name) ?? []
	if (source) return source.slice(-1).toLowerCase() + direction
	const component = styled.get(name)?.[1].replace("@", "american") ?? name
	const set = handler(component)?.tikz?.at(-1) ?? ""
	return /^\/tikz\/circuitikz\/([vi][<>^_]*)=/.exec(set)?.[1] ?? "l"
}
