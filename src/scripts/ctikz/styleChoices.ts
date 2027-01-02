import { DEFAULTS } from "../../generated/ctikz/components.ts"
import { OPTIONS } from "../../generated/ctikz/options.ts"

/**
 * CircuiTikZ's choices of a style which change the shapes of the library, as global defaults. The panel shows them as a
 * list, too, where the library offers one of their values as an option (`quadpoles style=inline`). Choices which only
 * change what a short name means (`resistor`, `inductor`, `logic ports`) are left out: the library uses full names.
 * `component text` is left out because two of its values set the same; `tripoles/mos style` and `tripoles/pmos style`
 * because the `arrowmos` switch and the Circle choice set the same.
 */
export const STYLE_CHOICES: { key: string; label: string }[] = [
	{ key: "american or shape", label: "Shape of American OR ports" },
	{ key: "european xnor style", label: "European XNOR style" },
	{ key: "logic ports origin", label: "Origin of logic ports" },
	{ key: "logic ports draw input leads", label: "Input leads of logic ports" },
	{ key: "logic ports draw output leads", label: "Output leads of logic ports" },
	{ key: "quadpoles style", label: "Style of transformers and quadpoles" },
	{ key: "thyristor style", label: "Thyristor style" },
	{ key: "transistors/arrow pos", label: "Arrow position of transistors" },
	{ key: "ootrans size", label: "Size of transformer sources" },
]

/** The values of a choice, e.g. "inline" and "inward" for `quadpoles style` */
export function choiceValues(key: string): string[] {
	const prefix = `/tikz/circuitikz/${key}/`
	return Object.keys(OPTIONS.handlers)
		.filter((handler) => handler.startsWith(prefix) && !handler.slice(prefix.length).includes("/"))
		.map((handler) => handler.slice(prefix.length))
}

/**
 * CircuiTikZ's value of a style choice: the one which sets only CircuiTikZ's defaults, or keeps the shapes. CircuiTikZ
 * doesn't store it, it sets TeX conditionals and parameters.
 */
export function circuitikzChoiceValue(key: string): string | undefined {
	return choiceValues(key).find((value) => {
		const handler = OPTIONS.handlers[`/tikz/circuitikz/${key}/${value}`]
		if (handler.shapes) {
			return Object.entries(handler.shapes).every(([from, to]) => from === to)
		}
		return Object.entries(handler.set ?? {}).every(([param, set]) => sameValue(DEFAULTS[param], set))
	})
}

/** The parameters or shapes that a style choice changes, to find the components it is for */
export function choiceTargets(key: string): { params: Set<string>; shapes: Set<string> } {
	const params = new Set<string>()
	const shapes = new Set<string>()
	for (const value of choiceValues(key)) {
		const handler = OPTIONS.handlers[`/tikz/circuitikz/${key}/${value}`]
		Object.keys(handler.set ?? {}).forEach((param) => params.add(param))
		Object.keys(handler.shapes ?? {}).forEach((shape) => shapes.add(shape))
	}
	return { params, shapes }
}

export const isStyleChoice = (key: string) => STYLE_CHOICES.some((choice) => choice.key === key)

/** e.g. 0.6 and ".6" */
function sameValue(a: unknown, b: unknown): boolean {
	if (a === b || String(a) === String(b)) {
		return true
	}
	const [x, y] = [Number(a), Number(b)]
	return typeof a !== "boolean" && typeof b !== "boolean" && !Number.isNaN(x) && !Number.isNaN(y) && x === y
}
