// The TikZ names of components in save objects. No browser imports, so the tests can load it.

/** A component as it is saved, the fields that matter here */
type Saved = { name?: string; components?: Saved[] }

/** Calls the function for the components and the ones in groups */
function forEachComponent(components: Saved[], callback: (component: Saved) => unknown) {
	for (const component of components) {
		callback(component)
		if (Array.isArray(component.components)) {
			forEachComponent(component.components, callback)
		}
	}
}

/**
 * Gives the components whose name is already taken a new one, e.g. "R1_2": with the same name twice, a reference in the
 * exported code could mean the wrong component.
 *
 * @param components they are not changed, the result has copies
 * @param taken the names of the components on the canvas
 */
export function makeNamesUnique<T>(
	components: T[],
	taken: Iterable<string>
): { components: T[]; renamed: { from: string; to: string }[] } {
	const copies = structuredClone(components)
	const used = new Set(taken)
	// a new name must not be the one of a component that comes later
	const own = new Set<string>()
	forEachComponent(copies as Saved[], ({ name }) => name && own.add(name))

	const renamed: { from: string; to: string }[] = []
	forEachComponent(copies as Saved[], (component) => {
		const from = component.name
		if (!from) {
			return
		}
		if (used.has(from)) {
			let number = 2
			while (used.has(`${from}_${number}`) || own.has(`${from}_${number}`)) number++
			component.name = `${from}_${number}`
			renamed.push({ from, to: component.name })
		}
		used.add(component.name!)
	})
	return { components: copies, renamed }
}

/** Removes the names of the component and the ones in its group: a copy can't have the same name */
export function removeNames(component: object) {
	forEachComponent([component as Saved], (saved) => delete saved.name)
}
