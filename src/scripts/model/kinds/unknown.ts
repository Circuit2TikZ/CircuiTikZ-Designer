import { type Component, createId } from "../component.ts"
import type { SavedFields } from "../feature.ts"
import { header, type Row } from "../rows.ts"
import { add, scaled, type Vector } from "../values.ts"

/**
 * Stands for a component of a save file that this version of the app doesn't know, or that has a value it can't use. It
 * keeps the save object, so the component isn't lost when the circuit is saved again.
 */
export interface Unknown extends Component {
	readonly kind: "unknown"
	readonly saved: SavedFields
	/** Why the component couldn't be loaded, if its type is known */
	readonly error: string | null
}

const isPoint = (value: unknown): value is Vector =>
	typeof value === "object" && value !== null && "x" in value && "y" in value

const pointsOf = (list: unknown) => (Array.isArray(list) ? list.filter(isPoint) : [])

const nameOf = ({ saved }: Unknown): string => String(saved.id ?? saved.type)

export const unknownKind = {
	create(saved: SavedFields, error: string | null = null): Unknown {
		// without the selection, which undo states have
		const { selected, ...content } = saved
		return { id: createId(), kind: "unknown", unknown: {}, saved: structuredClone(content), error }
	},

	write: ({ saved }: Unknown): Record<string, unknown> => structuredClone(saved),

	nameOf,

	/** Where it probably is: the fields with positions are the same for all components */
	positionOf({ saved }: Unknown): Vector {
		const points = isPoint(saved.position) ? [saved.position] : pointsOf(saved.points)
		return points.length > 0 ? scaled(points.reduce(add), 1 / points.length) : { x: 0, y: 0 }
	},

	moveBy({ saved }: Unknown, delta: Vector): Partial<Unknown> {
		const moved = (point: unknown) => (isPoint(point) ? { ...point, ...add(point, delta) } : point)
		return {
			saved: {
				...saved,
				...(isPoint(saved.position) && { position: moved(saved.position) }),
				...(Array.isArray(saved.points) && { points: saved.points.map(moved) }),
			},
		}
	},

	tikz: (component: Unknown): string =>
		`% ${component.error ? "component with an error" : "unknown component"}: ${nameOf(component).replace(/\s+/g, " ")}`,

	rows: (component: Unknown): Row<Unknown>[] => [
		header("info", "Info"),
		{ type: "info", id: "", category: "info", label: "ID", value: nameOf(component) },
		...(component.error ?
			([{ type: "info", id: "", category: "info", label: "Error", value: component.error }] as const)
		:	[]),
	],
}
