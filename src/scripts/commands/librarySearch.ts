import type { LibraryOption } from "../ctikz/library.ts"
import { type LibraryEntry, libraryEntries } from "./libraryEntries.ts"

export interface Hit {
	readonly entry: LibraryEntry
	/** If only an option of the component was found. It is switched on then. */
	readonly option?: FoundOption
}

interface FoundOption {
	/** As TikZ has it */
	readonly name: string
	readonly label: string
	readonly words: readonly string[]
}

interface Candidate {
	readonly entry: LibraryEntry
	readonly name: string
	readonly id: string
	readonly nameWords: readonly string[]
	readonly aliases: readonly string[]
	readonly idWords: readonly string[]
	readonly groupWords: readonly string[]
	readonly options: readonly FoundOption[]
}

/** Lower is better. What is found in the name counts nothing, except that short names come first. */
const SCORES = { exactName: -20, exactId: -15, exactAlias: -12, startOfName: -10, alias: 1, id: 3, option: 5, group: 8 }

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

const candidates = libraryEntries.map((entry): Candidate => {
	const { name, aliases, group, symbol, preset } = entry
	const id = symbol?.id ?? ""
	const toFound = ({ name, displayName }: LibraryOption): FoundOption => ({
		name,
		label: displayName ?? name,
		words: wordsOf(displayName ?? name),
	})
	return {
		entry,
		name: name.toLowerCase(),
		id: id.toLowerCase(),
		nameWords: wordsOf(name),
		aliases,
		idWords: wordsOf(id),
		// "Grounds and supply voltages" has nothing to do with AND gates
		groupWords: wordsOf(group).filter((word) => word !== "and"),
		// a preset has its own ones
		options:
			!symbol || preset ?
				[]
			:	[...symbol.options, ...symbol.choices.flatMap(({ options }) => options)].map(toFound),
	}
})

/** Whether one letter is missing, too many, wrong, or swapped with the next one */
function hasOneTypo(typed: string, correct: string): boolean {
	let start = 0
	while (start < typed.length && typed[start] === correct[start]) start++
	const [a, b] = [typed.slice(start), correct.slice(start)]
	return (
		a === b.slice(1) ||
		a.slice(1) === b ||
		a.slice(1) === b.slice(1) ||
		(a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2))
	)
}

/** With less than four letters, it would be similar to nearly everything */
const isTypoOf = (typed: string, word: string) =>
	typed.length >= 4 && [-1, 0, 1].some((more) => hasOneTypo(typed, word.slice(0, typed.length + more)))

/** Every typed word has to match a word. The best ones come first. */
function find(query: string, typed: readonly string[], matches: (typed: string, word: string) => boolean): Hit[] {
	const hits: { hit: Hit; score: number }[] = []
	for (const { entry, name, id, nameWords, aliases, idWords, groupWords, options } of candidates) {
		let option: FoundOption | undefined
		/** Undefined if it isn't found */
		const scoreOf = (part: string): number | undefined => {
			const isIn = (words: readonly string[]) => words.some((word) => matches(part, word))
			if (isIn(nameWords)) return 0
			if (isIn(aliases)) return SCORES.alias
			if (isIn(idWords)) return SCORES.id
			// several words can be about the same option
			const found = [...(option ? [option] : []), ...options].find(({ words }) => isIn(words))
			if (found && (!option || found === option)) {
				option = found
				return SCORES.option
			}
			return isIn(groupWords) ? SCORES.group : undefined
		}
		const scores = typed.map(scoreOf)
		if (scores.includes(undefined)) continue
		const bonus =
			name === query ? SCORES.exactName
			: id === query ? SCORES.exactId
			: aliases.includes(query) ? SCORES.exactAlias
			: name.startsWith(query) ? SCORES.startOfName
			: 0
		const score = scores.reduce<number>((sum, each) => sum + each!, bonus + nameWords.length / 10)
		hits.push({ hit: option ? { entry, option } : { entry }, score })
	}
	return hits.sort((a, b) => a.score - b.score).map(({ hit }) => hit)
}

/** What the library has for a text, the best first. Every word has to be the start of a word there. */
export function searchLibrary(text: string): Hit[] {
	const typed = wordsOf(text)
	if (typed.length === 0) return []
	const query = text.trim().toLowerCase()
	const hits = find(query, typed, (part, word) => word.startsWith(part))
	// typos only if nothing else is found
	return hits.length > 0 ? hits : find(query, typed, isTypoOf)
}
