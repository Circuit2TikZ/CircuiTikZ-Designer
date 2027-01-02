import { OPTIONS } from "../../../generated/ctikz/options.ts"
import { type BlockText, blockText, blockTextOptions, blockTextTitle, takeBlockText } from "../../ctikz/blockTexts.ts"
import { symbolThickness, thicknessKey } from "../../ctikz/classKeys.ts"
import { toHex } from "../../ctikz/color.ts"
import { textProblem } from "../../ctikz/latexText.ts"
import { type LibraryComponent, type LibraryNumber, type LibraryOption, numberOf, pinsOf } from "../../ctikz/library.ts"
import { circuitikzValue, effectiveParams, isDefaultOption } from "../../ctikz/nodeDrawing.ts"
import {
	isKnownDefault,
	numberOptions,
	offValue,
	switchedOption,
	tikzOption,
	valueName,
} from "../../ctikz/optionSwitches.ts"
import { MAX_COUNT, OPEN_KEY } from "../../ctikz/optstore.ts"
import {
	FLIPFLOP_PINS,
	labelList,
	pinLabel,
	pinLabelOptions,
	savedMuxPins,
	savedPinLabels,
	type SetPinLabel,
	takePinLabel,
} from "../../ctikz/pinLabels.ts"
import { choiceValues, isStyleChoice, STYLE_CHOICES } from "../../ctikz/styleChoices.ts"
import { type OptionValue, parseOption, type SavedOptions } from "../../save/legacyOptions.ts"
import { type Feature, readObject } from "../feature.ts"
import { type ChoiceEntry, header, MAX_FACTOR, MAX_LENGTH, type Row, type TypedLimits } from "../rows.ts"

/**
 * What is set on a component. Everything that is missing follows the global defaults, or is off if it has none. The save
 * file has all of it in one list of CircuiTikZ keys, `write` puts them there.
 */
export interface SymbolOptions {
	/** Options that are on or off, by their name in the library, e.g. "bodydiode" */
	readonly switches: Readonly<Record<string, boolean>>
	/** The name of the option that is chosen, by the name of the choice */
	readonly choices: Readonly<Record<string, string>>
	/** Of the lines of the symbol, relative to the line width */
	readonly thickness: number | null
	/** E.g. the number of pins, by their keys */
	readonly numbers: Readonly<Record<string, number>>
	/** E.g. of the segments of a display, by their keys. xcolor expressions like `red!50`. */
	readonly colors: Readonly<Record<string, string>>
	/** The texts inside of the symbol */
	readonly texts: Readonly<Partial<Record<BlockText, string>>>
	/** The labels of the pins of a flip-flop or a multiplexer */
	readonly pins: Readonly<Record<string, SetPinLabel>>
	/**
	 * Options that the panel doesn't offer, e.g. from a TikZ import or a newer version of the app. They are saved again,
	 * exported and drawn, if the drawing code knows them.
	 */
	readonly other: SavedOptions
}

export interface WithSymbolOptions {
	readonly options: SymbolOptions
}

/** The entry of a choice for "none of its options": it follows the global default if the choice can have one */
const DEFAULT_ENTRY = "-"

interface Choice {
	displayName: string
	/** whether none of the options is a choice, too */
	selectNone: boolean
	options: LibraryOption[]
	entries: ChoiceEntry[]
	/** Whether it chooses a value of one key, e.g. `tripoles/european not symbol`. It can then follow a global default. */
	hasDefault: boolean
}

/** The values that can be typed for a number: more than the slider offers, if CircuiTikZ has no limit */
function typedLimits(number: LibraryNumber): TypedLimits {
	const kind = OPTIONS.params[number.key]
	const steps = kind === "count"
	const largest =
		steps ? MAX_COUNT
		: kind === "length" ? MAX_LENGTH
		: MAX_FACTOR
	const [min, max] = number.limits ?? [number.min, largest]
	return { min, max, steps }
}

const nameOf = ({ name, displayName }: LibraryOption) => displayName ?? name

const without = <T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> =>
	Object.fromEntries(Object.entries(record).filter(([other]) => other !== key))

/** The same with another value, without it for null */
const withValue = <T>(record: Readonly<Record<string, T>>, key: string, value: T | null): Record<string, T> =>
	value === null ? without(record, key) : { ...record, [key]: value }

/** The options of one component of the library */
export function symbolOptions(symbol: LibraryComponent) {
	const { type, id, texts = [], numbers = [], colors = [], pinLabels: shape } = symbol
	const isNode = type === "node"
	const paramsWith = (options: string[]) => effectiveParams(type, id, options)
	/** Whether an option is in effect without being set on the component */
	const isDefault = (name: string) => isDefaultOption(type, id, name)

	// An option which is a value of a style, e.g. `quadpoles style=inline`, is a list of the style's values: the
	// component can then follow the global default, or set another value against it
	const isStyle = ({ name }: LibraryOption) => {
		const [key, value] = parseOption(name)
		return typeof value !== "boolean" && isStyleChoice(key)
	}
	const switches = symbol.options.filter((option) => !isStyle(option))
	const styles = symbol.options.filter(isStyle).map((option) => {
		const [key, offered] = parseOption(option.name)
		const prefix = option.name.slice(0, option.name.indexOf(key))
		return {
			displayName: STYLE_CHOICES.find((choice) => choice.key === key)!.label,
			selectNone: true,
			options: choiceValues(key).map((value) =>
				value === offered ? option : { name: `${prefix}${key}=${value}`, displayName: valueName(key, value) }
			),
		}
	})
	/** Options without an "off" in CircuiTikZ (`box`, `photo`, …) have no default either */
	const canFollowDefault = ({ name }: LibraryOption) => offValue(name) !== undefined

	/** CircuiTikZ's own value as an entry, if none of the offered ones is it, e.g. "…not symbol=triangle" */
	function circuitikzEntry({ options }: { options: LibraryOption[] }, key: string): ChoiceEntry[] {
		const value = circuitikzValue(type, id, key)
		if (value === undefined || options.some((option) => parseOption(option.name)[1] === value)) {
			return []
		}
		// written like the offered options, e.g. with "circuitikz/" for a node
		const first = options[0].name
		return [
			{
				key: `${first.slice(0, first.indexOf(key))}${key}=${value}`,
				name: `${valueName(key, value)} (CircuiTikZ)`,
			},
		]
	}

	const choices: Choice[] = [...styles, ...symbol.choices].map((choice) => {
		const parsed = choice.options.map((option) => parseOption(option.name))
		const key = parsed[0][0]
		const isOfOneKey = parsed.every(([other, value]) => other === key && typeof value !== "boolean")
		const hasDefault = choice.selectNone && isOfOneKey
		return {
			...choice,
			hasDefault,
			entries: [
				...(choice.selectNone ? [{ key: DEFAULT_ENTRY, name: "--default--" }] : []),
				...choice.options.map((option) => ({ key: option.name, name: nameOf(option) })),
				...(hasDefault ? circuitikzEntry(choice, key) : []),
			],
		}
	})
	const ownThicknessKey = thicknessKey(type, id)

	/**
	 * The switches, choices and the thickness that are set: their key and value like in a save file, and how they are
	 * written in TikZ, sorted by that. An option that is on is written as the library offers it.
	 */
	function setOptions(options: SymbolOptions): { key: string; value: OptionValue; written: string }[] {
		const on = (name: string) => {
			const [key, value] = parseOption(name)
			return { key, value, written: name }
		}
		const off = (name: string, value: boolean) => {
			const [key] = parseOption(name)
			// like the "on" option, e.g. with "circuitikz/" for a node
			const [offKey, offText] = switchedOption(key, value)
			const prefix = name.slice(0, name.indexOf(key))
			return { key, value, written: prefix + (offText === true ? offKey : `${offKey}=${offText}`) }
		}
		const set = [
			...switches.flatMap(({ name }) =>
				options.switches[name] === undefined ? []
				: options.switches[name] ? [on(name)]
				: [off(name, offValue(name)!)]
			),
			...choices.flatMap(({ displayName }) =>
				displayName in options.choices ? [on(options.choices[displayName])] : []
			),
		]
		if (ownThicknessKey && options.thickness !== null) {
			const [key, value] = [ownThicknessKey, options.thickness]
			set.push({ key, value, written: tikzOption(key, value, isNode) })
		}
		return set.sort((a, b) =>
			a.written < b.written ? -1
			: a.written > b.written ? 1
			: 0
		)
	}

	/** In the order of the library */
	const ordered = <T>(keys: string[], values: Readonly<Record<string, T | undefined>>): Record<string, T> =>
		Object.fromEntries(
			keys.flatMap((key) => {
				const value = values[key]
				return value === undefined ? [] : [[key, value]]
			})
		)
	const setNumbers = (options: SymbolOptions) =>
		ordered(
			numbers.map(({ key }) => key),
			options.numbers
		)
	const setColors = (options: SymbolOptions) =>
		ordered(
			colors.map(({ key }) => key),
			options.colors
		)
	const setTexts = (options: SymbolOptions) => ordered(texts, options.texts)
	/** First the pins that a new component has */
	const setPins = (options: SymbolOptions): Record<string, SetPinLabel> => {
		const first = shape === "flipflop" ? Object.keys(FLIPFLOP_PINS) : pinsOf(symbol, [], paramsWith([]))
		return ordered([...new Set([...first, ...Object.keys(options.pins)])], options.pins)
	}

	// The TikZ options, in the order in which CircuiTikZ gets them

	const untitled = (options: SymbolOptions): string[] => [
		...setOptions(options).map(({ written }) => written),
		...numberOptions(numbers, setNumbers(options), isNode),
		...Object.entries(setColors(options)).map(([key, color]) => tikzOption(key, color, isNode)),
	]
	const unlabeled = (options: SymbolOptions): string[] => [
		...untitled(options),
		...blockTextOptions(setTexts(options)),
	]
	/** The ones that the panel offers */
	const offered = (options: SymbolOptions): string[] => [
		...unlabeled(options),
		// after the options that set labels, too, e.g. `add async SR`
		...(shape ? pinLabelOptions(shape, setPins(options)) : []),
	]
	const others = ({ other }: SymbolOptions): string[] => {
		const isLabel = ([key]: [string, OptionValue]) => OPEN_KEY.test(key)
		const entries = Object.entries(other)
		return [
			...entries.filter((entry) => !isLabel(entry)).map(([key, value]) => tikzOption(key, value, isNode)),
			// those at other places than the ones of the panel, e.g. outside of a multiplexer
			...labelList("muxdemux", Object.fromEntries(entries.filter(isLabel))),
		]
	}

	function toSaved(options: SymbolOptions): SavedOptions {
		return {
			...Object.fromEntries(setOptions(options).map(({ key, value }) => [key, value])),
			...setNumbers(options),
			...setColors(options),
			...setTexts(options),
			...(shape ? savedPinLabels(shape, setPins(options)) : {}),
			...options.other,
		}
	}

	function fromSaved(saved: SavedOptions): SymbolOptions {
		const rest: SavedOptions = { ...saved }
		/** Takes a key and its value out of `rest`, if it is there */
		const take = (key: string, value: OptionValue | undefined) => {
			if (value === undefined || !Object.hasOwn(rest, key) || rest[key] !== value) {
				return false
			}
			delete rest[key]
			return true
		}
		/** Takes the values that can be used, the others stay in the other options */
		const takeValues = <T extends OptionValue>(
			keys: string[],
			isUsable: (value: OptionValue, key: string) => boolean
		) =>
			Object.fromEntries(
				keys.flatMap((key) => {
					const value = rest[key]
					if (!Object.hasOwn(rest, key) || !isUsable(value, key)) {
						return []
					}
					delete rest[key]
					return [[key, value as T]]
				})
			)

		const takenSwitches = switches.flatMap(({ name }) => {
			const [key, onValue] = parseOption(name)
			return (
				take(key, onValue) ? [[name, true]]
				: take(key, offValue(name)) ? [[name, false]]
				: []
			)
		})
		const takenChoices = choices.flatMap(({ displayName, selectNone, entries }) => {
			const entry = entries.find(({ key }) => key !== DEFAULT_ENTRY && take(...parseOption(key)))
			return (
				entry ? [[displayName, entry.key]]
				: selectNone ? []
				: [[displayName, entries[0].key]]
			)
		})
		const isNumber = (value: OptionValue) => typeof value === "number"
		const thickness = ownThicknessKey ? takeValues<number>([ownThicknessKey], isNumber)[ownThicknessKey] : undefined
		const takenNumbers = numbers.map(({ key, zero }) =>
			// Values that can't be drawn stay in the other options. So does a 0 that stands for another value.
			takeValues<number>(
				[key],
				(value) => isNumber(value) && isKnownDefault(key, value) && !(value === 0 && zero !== undefined)
			)
		)
		const takenColors = takeValues<string>(
			colors.map(({ key }) => key),
			// a color that the app doesn't know stays in the other options
			(value) => typeof value === "string" && toHex(value) !== undefined
		)
		const takenTexts = texts.flatMap((key) => {
			const text = takeBlockText(key, rest)
			return text === undefined ? [] : [[key, text]]
		})
		const labeledPins =
			shape === "flipflop" ? Object.keys(FLIPFLOP_PINS)
			: shape ? savedMuxPins(rest)
			: []
		const takenPins = labeledPins.flatMap((pin) => {
			const label = takePinLabel(shape!, pin, rest)
			return Object.keys(label).length > 0 ? [[pin, label]] : []
		})
		return {
			switches: Object.fromEntries(takenSwitches),
			choices: Object.fromEntries(takenChoices),
			thickness: thickness ?? null,
			numbers: Object.assign({}, ...takenNumbers),
			colors: takenColors,
			texts: Object.fromEntries(takenTexts),
			pins: Object.fromEntries(takenPins),
			other: rest,
		}
	}

	const feature: Feature<WithSymbolOptions> = {
		fields: ["options"],
		read: (saved) => ({ options: fromSaved((readObject(saved.options, "options") ?? {}) as SavedOptions) }),
		write({ options }) {
			const saved = toSaved(options)
			return Object.keys(saved).length > 0 ? { options: saved } : {}
		},
	}

	return {
		...feature,

		/** All of them as TikZ options */
		tikz: ({ options }: WithSymbolOptions): string[] => [...offered(options), ...others(options)],

		/** Only the ones that the panel offers: the drawing code may not know the others */
		offeredTikz: ({ options }: WithSymbolOptions): string[] => offered(options),

		toSaved: ({ options }: WithSymbolOptions): SavedOptions => toSaved(options),

		/** The options which the panel doesn't offer, as text for messages */
		describeOther: ({ options }: WithSymbolOptions): string =>
			Object.entries(options.other)
				.map(([key, value]) => (value === true ? key : `${key}=${value}`))
				.join(", "),

		/** The names of the options which are drawn: set on the component, or in effect through the global defaults */
		inEffect({ options }: WithSymbolOptions): string[] {
			return [
				...switches
					.filter(
						(option) =>
							options.switches[option.name] ?? (canFollowDefault(option) && isDefault(option.name))
					)
					.map(({ name }) => name),
				...choices.flatMap(({ displayName, hasDefault, options: all }) => {
					const chosen =
						options.choices[displayName] ??
						(hasDefault ? all.find(({ name }) => isDefault(name))?.name : undefined)
					return chosen === undefined ? [] : [chosen]
				}),
			]
		},

		/** @param otherDrawn whether the drawing code knows the options that the panel doesn't offer */
		rows({ options }: WithSymbolOptions, otherDrawn: boolean): Row<WithSymbolOptions>[] {
			const change = (values: Partial<SymbolOptions>) => ({ options: { ...options, ...values } })
			const drawn = paramsWith([...offered(options), ...(otherDrawn ? others(options) : [])])
			const rows: Row<WithSymbolOptions>[] = [
				{
					type: "importedOptions",
					id: "options:imported",
					category: "info",
					label: "Imported options",
					tooltip:
						"Options which the panel doesn't offer, kept from where the component came from. Without them, it follows the global defaults.",
					value: options.other,
					drawn: otherDrawn,
					set: (other) => change({ other }),
				},
			]
			if (ownThicknessKey) {
				rows.push({
					type: "defaultNumber",
					id: "options:thickness",
					category: "stroke",
					label: "Thickness",
					tooltip: "How thick the lines of the symbol are, relative to the line width",
					value: options.thickness,
					inherited: symbolThickness(type, id, others(options)),
					slider: { min: 0, max: 20, step: 0.1 },
					typed: { min: 0, max: MAX_FACTOR },
					set: (thickness) => change({ thickness }),
				})
			}
			if (
				[texts, numbers, colors, symbol.options, symbol.choices].every(({ length }) => length === 0) &&
				!shape
			) {
				return rows
			}
			rows.push(header("options", "Options", "options:header"))
			for (const key of texts) {
				rows.push({
					type: "symbolText",
					id: "options:text_" + key,
					category: "options",
					label: blockTextTitle(key),
					value: options.texts[key] ?? null,
					inherited: blockText(key, paramsWith(untitled(options))),
					problem: textProblem,
					set: (text) => change({ texts: withValue(options.texts as Record<string, string>, key, text) }),
				})
			}
			for (const number of numbers) {
				const { key, min, max, step } = number
				rows.push({
					type: "defaultNumber",
					id: "options:number_" + key,
					category: "options",
					label: number.displayName,
					value: options.numbers[key] ?? null,
					inherited: numberOf(symbol, key, drawn),
					slider: { min, max, step },
					typed: typedLimits(number),
					set: (value) => change({ numbers: withValue(options.numbers, key, value) }),
				})
			}
			for (const { key, displayName } of colors) {
				rows.push({
					type: "defaultColor",
					id: "options:color_" + key,
					category: "options",
					label: displayName,
					value: options.colors[key] ?? null,
					inherited: String(drawn[key]),
					set: (color) => change({ colors: withValue(options.colors, key, color) }),
				})
			}
			for (const option of switches) {
				const { name } = option
				const common = { id: "options:option" + name, category: "options", label: nameOf(option) } as const
				rows.push(
					canFollowDefault(option) ?
						{
							...common,
							type: "defaultSwitch",
							value: options.switches[name] ?? null,
							inherited: isDefault(name),
							set: (on) => change({ switches: withValue(options.switches, name, on) }),
						}
					:	{
							...common,
							type: "switch",
							value: options.switches[name] ?? false,
							standard: false,
							set: (on) => change({ switches: withValue(options.switches, name, on ? true : null) }),
						}
				)
			}
			for (const { displayName, entries, hasDefault } of choices) {
				const inherited =
					hasDefault ? entries.find(({ key }) => key !== DEFAULT_ENTRY && isDefault(key)) : undefined
				const defaultName =
					inherited ? `Default (${inherited.name.replace(/ \(CircuiTikZ\)$/, "")})` : "Default"
				rows.push({
					type: "choice",
					id: "options:enum_" + displayName,
					category: "options",
					label: displayName,
					value: options.choices[displayName] ?? DEFAULT_ENTRY,
					standard: entries[0].key,
					entries:
						hasDefault ?
							entries.map((entry) =>
								entry.key === DEFAULT_ENTRY ? { ...entry, name: defaultName } : entry
							)
						:	entries,
					set: (key) =>
						change({
							choices: withValue(options.choices, displayName, key === DEFAULT_ENTRY ? null : key),
						}),
				})
			}
			if (shape) {
				// flip-flops and multiplexers have no pins in common
				const pinsId = "options:pins_" + shape
				const params = paramsWith(unlabeled(options))
				rows.push(header("options", "Pins", pinsId + "_header"), {
					type: "pinLabels",
					id: pinsId,
					category: "options",
					label: "Pins",
					value: options.pins,
					// a flip-flop only has the pins with a label, but each one can get a label
					pins: shape === "flipflop" ? Object.keys(FLIPFLOP_PINS) : pinsOf(symbol, [], params),
					inherited: (pin) => pinLabel(shape, pin, params),
					set: (pins) => change({ pins }),
				})
			}
			return rows
		},
	}
}
