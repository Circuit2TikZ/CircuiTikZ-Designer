import type { Length, Unit } from "./values.ts"
import { UNIT_FACTORS } from "./values.ts"

/** An object of a save file. It can come from anywhere, so nothing is known about its values. */
export type SavedFields = Readonly<Record<string, unknown>>

/**
 * A part that several kinds of components can have, e.g. a label or poles: one file with plain functions for everything
 * that belongs to it. These two are for saving and the same for all of them. The others, for its rows, its drawing and
 * its TikZ code, take what they need from the kind as arguments. So a feature knows neither its kind nor the other
 * features, and the compiler refuses a kind that can't give it what it needs.
 *
 * The geometry of a component, in `geometry/`, is read and saved in the same way. But a component has exactly one: where it is
 * and how it is moved, turned and resized. Features may use it, it doesn't know them.
 *
 * @template Data the fields that the feature adds to the component
 */
export interface Feature<Data extends object> {
	/** The fields of the save file that belong to the feature. The ones of no feature are kept as unknown fields. */
	readonly fields: readonly string[]
	/**
	 * Reads its fields, missing ones get the values of a new component. Throws an error for a value that can't be used:
	 * the component is then shown as one with an error, and its save object stays as it is.
	 */
	read(saved: SavedFields): Data
	/** The fields for the save file, without the ones that are as in a new component */
	write(data: Data): Record<string, unknown>
}

/** A feature in a list with others */
export type AnyFeature = Feature<any>

/** What a list of features adds to a component: all of their fields */
export type DataOf<Features extends readonly AnyFeature[]> = UnionToIntersection<
	Features[number] extends Feature<infer Data> ? Data : never
>
type UnionToIntersection<Union> =
	(Union extends unknown ? (value: Union) => void : never) extends (value: infer Intersection) => void ? Intersection
	:	never

/** What all features read from a save object, and the fields that none of them knows */
export function readFeatures(
	features: readonly AnyFeature[],
	saved: SavedFields,
	otherFields: readonly string[]
): { data: object; unknown: Record<string, unknown> } {
	const known = new Set([...otherFields, ...features.flatMap(({ fields }) => fields)])
	const unknown = Object.entries(saved).filter(([key, value]) => !known.has(key) && value !== undefined)
	return {
		data: Object.assign({}, ...features.map((feature) => feature.read(saved))),
		unknown: structuredClone(Object.fromEntries(unknown)),
	}
}

/** The fields of all features for the save file, in the order of the list */
export function writeFeatures<Data>(features: readonly AnyFeature[], data: Data): Record<string, unknown> {
	return Object.assign({}, ...features.map((feature) => feature.write(data)))
}

/** Leaves out the undefined values */
export function compact(fields: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}

// Readers for values of save files

export function readObject(value: unknown, name: string): SavedFields | undefined {
	if (value === undefined || value === null) {
		return undefined
	}
	if (typeof value !== "object" || Array.isArray(value)) {
		throw new Error(`"${name}" isn't an object`)
	}
	return value as SavedFields
}

export function readText(value: unknown, name: string): string {
	if (typeof value !== "string" && typeof value !== "number") {
		throw new Error(`"${name}" isn't a text`)
	}
	return String(value)
}

/** In px: 264 m, LaTeX gives up at 5.75 m. The browser can't draw much larger numbers, or only inexactly. */
const MAX_NUMBER = 1e6

export function readNumber(value: unknown, name: string): number {
	const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value
	if (typeof number !== "number" || !Number.isFinite(number)) {
		throw new Error(`"${name}" isn't a number`)
	}
	if (Math.abs(number) > MAX_NUMBER) {
		throw new Error(`"${name}" is too large`)
	}
	return number
}

export const readOptional = <T>(value: unknown, name: string, read: (value: unknown, name: string) => T): T | null =>
	value === undefined || value === null ? null : read(value, name)

/** One of the keys of a choice */
export function readChoice<Key extends string>(value: unknown, entries: readonly { key: Key }[], name: string): Key {
	const entry = entries.find(({ key }) => key === value)
	if (!entry) {
		throw new Error(`"${name}" has the unknown value "${value}"`)
	}
	return entry.key
}

/** "0.12cm", old files also have { value: 0.12, unit: "cm" } */
export function readLength(value: unknown, name: string): Length {
	const [number, unit] =
		typeof value === "string" ?
			(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(value)?.slice(1) ?? [])
		: typeof value === "object" && value !== null && "value" in value ?
			[value.value, "unit" in value ? value.unit : ""]
		:	[value, ""]
	if (unit !== "" && !(typeof unit === "string" && unit in UNIT_FACTORS)) {
		throw new Error(`"${name}" isn't a length`)
	}
	return { value: readNumber(number, name), unit: unit as Unit | "" }
}
