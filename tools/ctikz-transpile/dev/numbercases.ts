import type { LibraryNumber } from "../../../src/scripts/ctikz/library.ts"

/** Values of a component's numbers for the comparisons with LaTeX: each one on its own, and some of all together */
export function numberCases(numbers: LibraryNumber[] = []): Record<string, number>[] {
	if (numbers.length === 0) return []
	const at = ({ min, max, step }: LibraryNumber, part: number) =>
		Number((min + Math.round(((max - min) * part) / step) * step).toFixed(6))
	const single = numbers.flatMap((n) => [n.min, at(n, 0.2), n.max].map((value) => ({ [n.key]: value })))
	const all = [0.1, 0.3].map((part) => Object.fromEntries(numbers.map((n) => [n.key, at(n, part)])))
	return [...single, ...all]
}
