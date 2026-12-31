// The labels of the pins of flip-flops and multiplexers: a text, a clock wedge and a negation circle for each pin. No
// browser imports, so the tests can load this file.
import type { OptionValue } from "../save/legacyOptions.ts"
import { tikzOption } from "./optionSwitches.ts"
import { OPEN_KEY } from "./optstore.ts"

/** The shapes whose pins have labels */
export type LabeledShape = "flipflop" | "muxdemux"

export interface PinLabel {
	text: string
	clock: boolean
	negated: boolean
}

/** What is set on a component. Missing ones are those of CircuiTikZ's style, e.g. the "D" of `flipflop D`. */
export type SetPinLabel = Partial<PinLabel>

/** The pins and how they are called in the keys */
export const FLIPFLOP_PINS: Record<string, string> = {
	"pin 1": "1",
	"pin 2": "2",
	"pin 3": "3",
	"pin 4": "4",
	"pin 5": "5",
	"pin 6": "6",
	"up": "u",
	"down": "d",
}

interface LabelKeys {
	path: string
	/** the option that takes a list of them */
	list: string
	/** what comes before the name of the pin: `t1` is the text of pin 1, `c1` its clock wedge, `n1` its circle */
	prefixes: Record<keyof PinLabel, string>
	/** the name of a pin in the keys */
	pinKey: (pin: string) => string
	/** whether a number means that the wedge or the circle is drawn */
	isOn: (value: number) => boolean
}
const KEYS: Record<LabeledShape, LabelKeys> = {
	flipflop: {
		path: "multipoles/flipflop/",
		list: "flipflop def",
		prefixes: { text: "t", clock: "c", negated: "n" },
		pinKey: (pin) => FLIPFLOP_PINS[pin],
		isOn: (value) => value > 0,
	},
	// The text inside at the pin. CircuiTikZ has more places for texts (`LU1`, `N`, …) and wedges (`wiL1`).
	muxdemux: {
		path: "multipoles/muxdemux/label/",
		list: "muxdemux label",
		prefixes: { text: "", clock: "c", negated: "n" },
		pinKey: (pin) => pin.replace(/^([lrbt])pin /, (_, side: string) => side.toUpperCase()),
		isOn: (value) => value !== 0,
	},
}

function labelKey(shape: LabeledShape, pin: string, part: keyof PinLabel): string {
	const { path, prefixes, pinKey } = KEYS[shape]
	return path + prefixes[part] + pinKey(pin)
}

/** How a pin is called in the panel: "Pin 1", "Left 1" */
export function pinTitle(pin: string): string {
	const sides: Record<string, string> = { l: "left", r: "right", b: "bottom", t: "top" }
	const title = pin.replace(/^([lrbt])pin /, (_, side: string) => sides[side] + " ")
	return title[0].toUpperCase() + title.slice(1)
}

/** The label of a pin that is drawn, `params`: the parameters of the drawing */
export function pinLabel(shape: LabeledShape, pin: string, params: Record<string, unknown>): PinLabel {
	const get = (part: keyof PinLabel) => params[labelKey(shape, pin, part)]
	const isOn = (value: unknown) => KEYS[shape].isOn(Number(value ?? 0))
	return {
		// TeX writes a space after a command
		text: String(get("text") ?? "").replace(/(\\[a-zA-Z]+) \{/g, "$1{"),
		clock: isOn(get("clock")),
		negated: isOn(get("negated")),
	}
}

/** The pins of a flip-flop which CircuiTikZ draws: only those with a label */
export function labeledPins(params: Record<string, unknown>): string[] {
	return Object.keys(FLIPFLOP_PINS).filter((pin) => {
		const { text, clock, negated } = pinLabel("flipflop", pin, params)
		return text !== "" || clock || negated
	})
}

/** The labels as they are saved, by their keys */
export function savedPinLabels(shape: LabeledShape, labels: Record<string, SetPinLabel>): Record<string, OptionValue> {
	const saved: Record<string, OptionValue> = {}
	for (const [pin, { text, clock, negated }] of Object.entries(labels)) {
		if (text !== undefined) saved[labelKey(shape, pin, "text")] = text
		if (clock !== undefined) saved[labelKey(shape, pin, "clock")] = Number(clock)
		if (negated !== undefined) saved[labelKey(shape, pin, "negated")] = Number(negated)
	}
	return saved
}

/** The labels as a TikZ option, `flipflop def={t1=A, c1=1}`, or none */
export function pinLabelOptions(shape: LabeledShape, labels: Record<string, SetPinLabel>): string[] {
	return labelList(shape, savedPinLabels(shape, labels))
}

/** Saved labels as a TikZ option, or none. For a multiplexer, also those that aren't in the panel. */
export function labelList(shape: LabeledShape, saved: Record<string, OptionValue>): string[] {
	const { path, list } = KEYS[shape]
	const items = Object.entries(saved).map(([key, value]) => tikzOption(key.slice(path.length), value, false))
	return items.length > 0 ? [`${list}={${items.join(", ")}}`] : []
}

const FLIPFLOP_TEXTS = new Set(Object.keys(FLIPFLOP_PINS).map((pin) => labelKey("flipflop", pin, "text")))

/** Whether a key is the text of a label: it stays a text, also if it looks like a number */
export function isPinText(shape: LabeledShape, key: string): boolean {
	return shape === "flipflop" ? FLIPFLOP_TEXTS.has(key) : OPEN_KEY.test(key) && !/\/(?:c|n|wi|wo)[LRBT]\d+$/.test(key)
}

/** The multiplexer pins which have a label in saved options, also if the multiplexer has fewer pins */
export function savedMuxPins(options: Record<string, OptionValue>): string[] {
	const names = Object.keys(options).flatMap((key) => {
		const [, side, number] = /^multipoles\/muxdemux\/label\/[cn]?([LRBT])([1-9]\d*)$/.exec(key) ?? []
		return side ? [`${side.toLowerCase()}pin ${number}`] : []
	})
	return [...new Set(names)]
}

/** Takes the label of a pin out of saved options. What can't be used stays there. */
export function takePinLabel(shape: LabeledShape, pin: string, options: Record<string, OptionValue>): SetPinLabel {
	const label: SetPinLabel = {}
	const textKey = labelKey(shape, pin, "text")
	const text = options[textKey]
	if (text !== undefined && hasClosedBraces(String(text))) {
		label.text = String(text)
		delete options[textKey]
	}
	for (const part of ["clock", "negated"] as const) {
		const key = labelKey(shape, pin, part)
		const value = options[key]
		if (typeof value === "number") {
			label[part] = KEYS[shape].isOn(value)
			delete options[key]
		}
	}
	return label
}

export function hasClosedBraces(text: string): boolean {
	let depth = 0
	for (const [token] of text.matchAll(/\\.|[{}]/gs)) {
		if (token === "{") depth++
		if (token === "}" && --depth < 0) return false
	}
	return depth === 0
}

/** Commands which LaTeX allows in a text outside of `$…$`, of those that somebody could want in a label */
const TEXT_COMMANDS = /^\\(?:ctikztextnot|text(?:bf|it|rm|sf|tt|sl|sc|up|md)?|mbox|hbox|[^a-zA-Z])$/

/** Before a character without a backslash of its own: in `\\%`, the backslashes are a line break */
const UNESCAPED = String.raw`(?<=(?:^|[^\\])(?:\\\\)*)`
const DOLLAR = new RegExp(UNESCAPED + String.raw`\$`)

/** What is wrong with a label, or "": it would stop LaTeX */
export function pinTextProblem(text: string): string {
	if (/(?:^|[^\\])(?:\\\\)*\\$/.test(text)) return "There is nothing after the last \\."
	if (!hasClosedBraces(text)) return "Each { needs a }."
	const special = new RegExp(`${UNESCAPED}[%#&]`).exec(text)
	if (special) return `Write \\${special[0]} instead of ${special[0]}.`
	const parts = text.split(DOLLAR)
	if (parts.length % 2 === 0) return "Each $ needs a second one."
	for (const outside of parts.filter((_, i) => i % 2 === 0)) {
		const command = (outside.match(/\\(?:[a-zA-Z]+|.)/gs) ?? []).find((command) => !TEXT_COMMANDS.test(command))
		if (command) return `${command} needs $ around it, e.g. $${command}$.`
		const math = new RegExp(`${UNESCAPED}[_^]`).exec(outside)
		if (math) return `${math[0]} needs $ around it, e.g. $Q${math[0]}1$.`
	}
	return ""
}

/** The label as a formula for MathJax, which only knows formulas */
export function pinTextAsFormula(text: string): string {
	return text
		.split(DOLLAR)
		.map((part, i) => (i % 2 === 1 ? `{${part}}` : textAsFormula(part)))
		.join("")
}

function textAsFormula(text: string): string {
	let out = ""
	// a command with its argument (one level of braces inside), another command, or plain text
	for (const [token, command, argument] of text.matchAll(
		/\\([a-zA-Z]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}|\\(?:[a-zA-Z]+|.)|[^\\]+/gs
	)) {
		if (command === "ctikztextnot") out += `\\overline{${textAsFormula(argument)}}`
		else if (command) out += command === "hbox" ? `\\text{${argument}}` : token
		else if (token.startsWith("\\")) out += token + " "
		else out += `\\text{${token.replace(/[{}]/g, "")}}`
	}
	return out
}
