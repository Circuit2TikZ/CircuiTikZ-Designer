import { type ComponentId, createId } from "../model/component.ts"
import type { Group } from "../model/kinds/group.ts"
import type { Editor } from "../editor/editor.ts"

/** Whether they can be put into a group: several that are in the same one, or in none */
export const canGroup = ({ document }: Editor, ids: readonly ComponentId[]) =>
	ids.length > 1 && new Set(ids.map((id) => document.parentOf(id))).size === 1

/** Puts components into a new group, which is where the first of them was, and selects it */
export function group({ document, selection }: Editor, ids: readonly ComponentId[]) {
	const parent = document.parentOf(ids[0])
	const all = parent === null ? document.components : document.get(parent).members!
	const members = all.map(({ id }) => id).filter((id) => ids.includes(id))
	const group: Group = { id: createId(), kind: "group", unknown: {}, members: [] }
	document.batch(() => {
		document.add(group, document.placeOf(members[0]))
		members.forEach((id, index) => document.move(id, { parent: group.id, index }))
	})
	selection.set([group.id])
}

/** Takes the members out of groups and selects them */
export function ungroup({ document, selection }: Editor, groups: readonly ComponentId[]) {
	const membersOf = (id: ComponentId) => (document.get(id).members ?? []).map((member) => member.id)
	const all = groups.flatMap(membersOf)
	document.batch(() => {
		for (const id of groups) {
			const { parent, index } = document.placeOf(id)
			membersOf(id).forEach((member, i) => document.move(member, { parent, index: index + 1 + i }))
			document.remove(id)
		}
	})
	selection.set(all)
}

/** Removes components, and the groups that have nothing left in them */
export function removeComponents({ document }: Editor, ids: readonly ComponentId[]) {
	document.batch(() => {
		for (const id of ids) {
			let removed = id
			for (let parent = document.parentOf(id); parent !== null; parent = document.parentOf(parent)) {
				if (document.get(parent).members!.length > 1) break
				removed = parent
			}
			document.remove(removed)
		}
	})
}
