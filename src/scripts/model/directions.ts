import type { Vector } from "./values.ts"

/** An anchor of a node, e.g. "north east" */
export interface Direction {
	key: string
	/** As in TikZ */
	name: string
	/** From the middle, 1 is the edge. y points down. */
	direction: Vector
	/** The mouse cursor of its resize handle */
	pointer?: string
}

export const CENTER: Direction = { key: "center", name: "center", direction: { x: 0, y: 0 } }

export const DIRECTIONS: Direction[] = [
	CENTER,
	{ key: "north", name: "north", direction: { x: 0, y: -1 }, pointer: "ns-resize" },
	{ key: "south", name: "south", direction: { x: 0, y: 1 }, pointer: "ns-resize" },
	{ key: "east", name: "east", direction: { x: 1, y: 0 }, pointer: "ew-resize" },
	{ key: "west", name: "west", direction: { x: -1, y: 0 }, pointer: "ew-resize" },
	{ key: "northeast", name: "north east", direction: { x: 1, y: -1 }, pointer: "nesw-resize" },
	{ key: "northwest", name: "north west", direction: { x: -1, y: -1 }, pointer: "nwse-resize" },
	{ key: "southeast", name: "south east", direction: { x: 1, y: 1 }, pointer: "nwse-resize" },
	{ key: "southwest", name: "south west", direction: { x: -1, y: 1 }, pointer: "nesw-resize" },
]

/** The entry of a choice for "no direction is chosen" */
export const DEFAULT_DIRECTION = "default"

export const directionEntries = [
	{ key: DEFAULT_DIRECTION, name: DEFAULT_DIRECTION },
	...DIRECTIONS.map(({ key, name }) => ({ key, name })),
]

export const directionOfKey = (key: string): Direction =>
	DIRECTIONS.find((direction) => direction.key === key) ?? CENTER

export function closestDirection({ x, y }: Vector): Direction {
	const distance = ({ direction }: Direction) => (direction.x - x) ** 2 + (direction.y - y) ** 2
	return DIRECTIONS.reduce((closest, next) => (distance(next) < distance(closest) ? next : closest))
}
