// The texts inside of blocks, e.g. `twoport, t=ADC`. No browser imports, so the tests can load this file.
import type { OptionValue } from "../save/legacyOptions.ts"
import { tikzOption } from "./optionSwitches.ts"
import { hasClosedBraces, pinTextProblem } from "./pinLabels.ts"

/** CircuiTikZ's key of a text. It is also the key in save files. */
export type BlockText = "t" | "t1" | "t2"

const PATH = "bipoles/twoport/"
/** `alias`: another key, `param`: the parameter of the drawing */
const TEXTS: Record<BlockText, { title: string; alias: string; param: string }> = {
	t: { title: "Text", alias: "text", param: PATH + "text" },
	t1: { title: "Input text", alias: "text in", param: PATH + "text in" },
	t2: { title: "Output text", alias: "text out", param: PATH + "text out" },
}

/** The texts of a symbol whose drawing reads these parameters */
export function blockTextsOf(params: string[]): BlockText[] {
	return (Object.keys(TEXTS) as BlockText[]).filter((key) => params.includes(TEXTS[key].param))
}

/** How a text is called in the panel */
export const blockTextTitle = (key: BlockText) => TEXTS[key].title

/** The text that is drawn, `params`: the parameters of the drawing */
export function blockText(key: BlockText, params: Record<string, unknown>): string {
	// TeX writes a space after a command
	return String(params[TEXTS[key].param] ?? "").replace(/(\\[a-zA-Z]+) \{/g, "$1{")
}

/** Texts as TikZ options. The nodes know the short keys, too. */
export function blockTextOptions(texts: Partial<Record<BlockText, string>>): string[] {
	return Object.entries(texts).map(([key, text]) => tikzOption(key, text, false))
}

/** The text that a TikZ option sets, if it is one of `offered` */
export function blockTextOfOption(writtenKey: string, offered: BlockText[], isNode: boolean): BlockText | undefined {
	const written = writtenKey.trim().replace(/^\/tikz\//, "")
	const key = written.replace(/^circuitikz\//, "")
	return offered.find(
		(text) =>
			key === text ||
			// `text` is TikZ's text color in the options of a node, which aren't searched in /tikz/circuitikz
			((!isNode || key !== written) && (key === TEXTS[text].alias || key === TEXTS[text].param))
	)
}

/**
 * Takes a text out of saved options, also from its other keys: older versions saved the key of the TikZ code. What
 * can't be used stays there.
 */
export function takeBlockText(key: BlockText, options: Record<string, OptionValue>): string | undefined {
	const saved = [key, TEXTS[key].alias, TEXTS[key].param].find((name) => Object.hasOwn(options, name))
	if (saved === undefined || !hasClosedBraces(String(options[saved]))) {
		return undefined
	}
	const text = String(options[saved])
	delete options[saved]
	return text
}

/** What is wrong with a text, or "". It can start with a size, like `\small ADC`. */
export function blockTextProblem(text: string): string {
	return pinTextProblem(text.replace(/^\\(?:tiny|scriptsize|footnotesize|small|normalsize|large)(?![a-zA-Z])/, ""))
}
