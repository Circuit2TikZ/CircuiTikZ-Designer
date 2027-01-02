import type { Component } from "./component.ts"

/** The TikZ names of components, also of the ones in groups */
export function namesOf(components: readonly Component[], names = new Set<string>()): Set<string> {
	for (const component of components) {
		if ("name" in component && component.name) {
			names.add(component.name as string)
		}
		namesOf(component.members ?? [], names)
	}
	return names
}

/** Creates names that no component has, for the ones that need a name in the TikZ code but don't have one: N1, N2, … */
export function nameCreator(components: readonly Component[]): (prefix: string) => string {
	const taken = namesOf(components)
	const last = new Map<string, number>()
	return (prefix) => {
		let number = (last.get(prefix) ?? 0) + 1
		while (taken.has(prefix + number)) number++
		last.set(prefix, number)
		return prefix + number
	}
}
