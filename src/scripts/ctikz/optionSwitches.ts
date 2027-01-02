// How on/off options are switched off. In save files and in the global defaults, an option is its "on" key with a
// value: true or false, or the value it is offered with (`bipoles/wfuse/dots=false`). A missing key follows the global
// default. No browser imports, so the tests can load this file.
import { OPTIONS } from "../../generated/ctikz/options.ts"
import type { LibraryNumber } from "./library.ts"
import { isCount, isTooLarge, OPEN_KEY } from "./optstore.ts"
import { parseOption, type OptionKey, type OptionValue } from "../save/legacyOptions.ts"

/**
 * On/off options with a key of their own for "off". `bodydiode=false` would switch the body diode *on* in CircuiTikZ,
 * so `"bodydiode": false` is written as `nobodydiode`. tests/save checks that "off" undoes "on" for each pair.
 */
export const OFF_KEYS: Record<string, string> = {
	"arrowmos": "noarrowmos",
	"bodydiode": "nobodydiode",
	"bulk": "nobulk",
	"diode straight whiskers": "diode sloped whiskers",
	"ferroel gate": "no ferroel gate",
	"hide numbers": "show numbers",
	"led arrows from cathode": "led arrows from anode",
	"no input leads": "input leads",
	"no output leads": "output leads",
	"no topmark": "topmark",
	"noinv input up": "noinv input down",
	"noinv output down": "noinv output up",
	"pd arrows to cathode": "pd arrows to anode",
	"rotated instruments": "straight instruments",
	"rotated numbers": "straight numbers",
	"schottky base": "no schottky base",
	"solderdot": "nosolderdot",
	"twolineschoke": "onelinechoke",
}

/**
 * The value which switches an offered on/off option off: false for a pair of keys and for flags (`tr circle=false`),
 * the other boolean for an option offered with a value (`bipoles/wfuse/dots=false`). Undefined if CircuiTikZ has no
 * "off" for it (`box`, `photo`, `nogate`, …): such options have no default either.
 *
 * @param name the option as the library offers it, e.g. "bodydiode"
 */
export function offValue(name: string): boolean | undefined {
	const [key, value] = parseOption(name)
	if (typeof value !== "boolean") {
		return undefined
	}
	const handler = OPTIONS.handlers[`/tikz/circuitikz/${key}`] ?? OPTIONS.handlers[`/tikz/${key}`]
	return key in OFF_KEYS || handler?.flag ? !value : undefined
}

/** A key and its value as they are written in TikZ: `bodydiode: false` is `nobodydiode` */
export function switchedOption(key: string, value: OptionValue): OptionKey {
	return value === false && key in OFF_KEYS ? [OFF_KEYS[key], true] : [key, value]
}

/** Names of CircuiTikZ's own values which the library doesn't offer and which don't read well as they are */
const VALUE_NAMES: Record<string, Record<string, string>> = {
	"tripoles/hemt/source arrow": { "0": "no arrow" },
	"logic ports draw input leads": { true: "drawn", false: "not drawn" },
	"logic ports draw output leads": { true: "drawn", false: "not drawn" },
}

/** How a value of a choice is shown, e.g. "no arrow" for `tripoles/hemt/source arrow=0` */
export function valueName(key: string, value: OptionValue): string {
	return VALUE_NAMES[key]?.[String(value)] ?? String(value)
}

/**
 * An option as it is written in TikZ code. Keys are relative to /tikz/circuitikz, then /tikz, like in `to[…]`, so the
 * options of nodes need "circuitikz/" if there is no /tikz key with this name. An option that is off is written with
 * its key for "off", if it has one (`nobodydiode`).
 */
export function tikzOption(onKey: string, onValue: OptionValue, isNode: boolean): string {
	const [key, value] = switchedOption(onKey, onValue)
	const fullKey =
		isNode && !(OPTIONS.handlers["/tikz/" + key] && !OPTIONS.handlers["/tikz/circuitikz/" + key]) ?
			"circuitikz/" + key
		:	key
	if (value === true) {
		return fullKey
	}
	// TeX can't read exponents (1e-7)
	const text = typeof value === "number" && value !== 0 && Math.abs(value) < 1e-6 ? value.toFixed(6) : String(value)
	return fullKey + "=" + (text === "" || /[,=\[\]{}]/.test(text) ? `{${text}}` : text)
}

/** Numbers of a component as they are written in TikZ code: those of a `muxdemux` are together in one `muxdemux def={…}` */
export function numberOptions(numbers: LibraryNumber[], values: Record<string, number>, isNode: boolean): string[] {
	const options: string[] = []
	const lists = new Map<string, string[]>()
	for (const { key, name = key, list } of numbers) {
		if (!Object.hasOwn(values, key)) {
			continue
		}
		if (list) {
			lists.set(list, [...(lists.get(list) ?? []), tikzOption(name, values[key], false)])
		} else {
			options.push(tikzOption(name, values[key], isNode))
		}
	}
	return [...options, ...[...lists].map(([list, items]) => `${list}={${items.join(", ")}}`)]
}

/**
 * Whether the drawing and the export know a global default: a choice needs one of its values, other keys a boolean, a
 * number or a string, a count a whole number. None of the numbers can be too large. Keys are relative to /tikz/circuitikz.
 */
export function isKnownDefault(key: string, value: unknown): value is OptionValue {
	const handler = OPTIONS.handlers[`/tikz/circuitikz/${key}`]
	if (handler?.choice) {
		return `/tikz/circuitikz/${key}/${value}` in OPTIONS.handlers
	}
	if ((OPTIONS.params[key] === "count" && !isCount(value)) || isTooLarge(OPTIONS.params[key], Number(value))) {
		return false
	}
	return (
		(key in OPTIONS.params || handler !== undefined || OPEN_KEY.test(key)) &&
		(typeof value === "boolean" || typeof value === "number" || typeof value === "string")
	)
}
