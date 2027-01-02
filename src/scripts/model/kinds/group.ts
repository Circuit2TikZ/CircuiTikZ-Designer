import { type Component, createId } from "../component.ts"
import type { SavedFields } from "../feature.ts"

/** Several components that are selected and moved together. It has no geometry of its own, only the ones of its members. */
export interface Group<Member extends Component = Component> extends Component {
	readonly kind: "group"
	readonly members: readonly Member[]
}

/** The members can be of any kind, so the functions for them are arguments */
export const groupKind = {
	read<Member extends Component>(saved: SavedFields, readMember: (saved: SavedFields) => Member): Group<Member> {
		const { type, selected, components, ...unknown } = saved
		if (!Array.isArray(components) || components.length === 0) {
			throw new Error("It has no components")
		}
		return { id: createId(), kind: "group", unknown: structuredClone(unknown), members: components.map(readMember) }
	},

	write: <Member extends Component>(
		{ unknown, members }: Group<Member>,
		writeMember: (member: Member) => Record<string, unknown>
	): Record<string, unknown> => ({
		...structuredClone(unknown),
		type: "group",
		components: members.map(writeMember),
	}),

	/** @param members the code of each member */
	tikz: (members: string[]): string =>
		["\\begin{scope}", ...members.map((code) => "\t" + code.replaceAll("\n", "\n\t")), "\\end{scope}"].join("\n"),
}
