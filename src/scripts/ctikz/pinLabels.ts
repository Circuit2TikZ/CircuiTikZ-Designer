// The labels of flip-flop pins: a text, a clock wedge and a negation circle for each pin. No browser imports, so the tests
// can load this file.
import type { OptionValue } from "../save/legacyOptions.ts"
import { tikzOption } from "./optionSwitches.ts"

export interface PinLabel {
	text: string
	clock: boolean
	negated: boolean
}

/** What is set on a component. Missing ones are those of CircuiTikZ's style, e.g. the "D" of `flipflop D`. */
export type SetPinLabel = Partial<PinLabel>

/** The pins and how they are called in the keys: `t1` is the text of pin 1, `c1` its clock wedge, `n1` its circle */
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
const PATH = "multipoles/flipflop/"
const LIST = "flipflop def"

/** The label of a pin that is drawn, `params`: the parameters of the drawing */
export function pinLabel(pin: string, params: Record<string, unknown>): PinLabel {
	const get = (kind: string) => params[PATH + kind + FLIPFLOP_PINS[pin]]
	return {
		// TeX writes a space after a command
		text: String(get("t") ?? "").replace(/(\\[a-zA-Z]+) \{/g, "$1{"),
		clock: Number(get("c")) > 0,
		negated: Number(get("n")) > 0,
	}
}

/** The pins which CircuiTikZ draws: only those with a label */
export function labeledPins(params: Record<string, unknown>): string[] {
	return Object.keys(FLIPFLOP_PINS).filter((pin) => {
		const { text, clock, negated } = pinLabel(pin, params)
		return text !== "" || clock || negated
	})
}

/** The labels as they are saved, by their keys */
export function savedPinLabels(labels: Record<string, SetPinLabel>): Record<string, OptionValue> {
	const saved: Record<string, OptionValue> = {}
	for (const [pin, { text, clock, negated }] of Object.entries(labels)) {
		const name = FLIPFLOP_PINS[pin]
		if (text !== undefined) saved[`${PATH}t${name}`] = text
		if (clock !== undefined) saved[`${PATH}c${name}`] = Number(clock)
		if (negated !== undefined) saved[`${PATH}n${name}`] = Number(negated)
	}
	return saved
}

/** The labels as a TikZ option, `flipflop def={t1=A, c1=1}`, or none */
export function pinLabelOptions(labels: Record<string, SetPinLabel>): string[] {
	const items = Object.entries(savedPinLabels(labels)).map(([key, value]) =>
		tikzOption(key.slice(PATH.length), value, false)
	)
	return items.length > 0 ? [`${LIST}={${items.join(", ")}}`] : []
}

/** Whether a key is the text of a pin: it stays a text, also if it looks like a number */
export const isPinText = (key: string) => Object.values(FLIPFLOP_PINS).some((name) => key === `${PATH}t${name}`)

/** Takes the label of a pin out of saved options. What can't be used stays there. */
export function takePinLabel(pin: string, options: Record<string, OptionValue>): SetPinLabel {
	const label: SetPinLabel = {}
	const name = FLIPFLOP_PINS[pin]
	const text = options[`${PATH}t${name}`]
	if (text !== undefined && hasClosedBraces(String(text))) {
		label.text = String(text)
		delete options[`${PATH}t${name}`]
	}
	for (const [kind, letter] of [
		["clock", "c"],
		["negated", "n"],
	] as const) {
		const key = `${PATH}${letter}${name}`
		if (typeof options[key] === "number") {
			label[kind] = options[key] > 0
			delete options[key]
		}
	}
	return label
}

function hasClosedBraces(text: string): boolean {
	let depth = 0
	for (const [token] of text.matchAll(/\\.|[{}]/gs)) {
		if (token === "{") depth++
		if (token === "}" && --depth < 0) return false
	}
	return depth === 0
}

/** Commands which LaTeX allows in a text outside of `$…$`, of those that somebody could want in a label */
const TEXT_COMMANDS = /^\\(?:ctikztextnot|text(?:bf|it|rm|sf|tt|sl|sc|up|md)?|mbox|hbox|[^a-zA-Z])$/

/** What is wrong with a label, or "": it would stop LaTeX */
export function pinTextProblem(text: string): string {
	if (/(?:^|[^\\])(?:\\\\)*\\$/.test(text)) return "There is nothing after the last \\."
	if (!hasClosedBraces(text)) return "Each { needs a }."
	const special = /(?<!\\)[%#&]/.exec(text)
	if (special) return `Write \\${special[0]} instead of ${special[0]}.`
	const parts = text.split(/(?<!\\)\$/)
	if (parts.length % 2 === 0) return "Each $ needs a second one."
	for (const outside of parts.filter((_, i) => i % 2 === 0)) {
		const command = (outside.match(/\\(?:[a-zA-Z]+|.)/gs) ?? []).find((command) => !TEXT_COMMANDS.test(command))
		if (command) return `${command} needs $ around it, e.g. $${command}$.`
		const math = /(?<!\\)[_^]/.exec(outside)
		if (math) return `${math[0]} needs $ around it, e.g. $Q${math[0]}1$.`
	}
	return ""
}

/** The label as a formula for MathJax, which only knows formulas */
export function pinTextAsFormula(text: string): string {
	return text
		.split(/(?<!\\)\$/)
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
