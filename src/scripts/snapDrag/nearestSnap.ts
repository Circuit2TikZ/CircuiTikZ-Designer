/**
 * @module nearestSnap
 */

type XY = { x: number; y: number }

/** Two shifts are the same if they differ by less than this in x and y, in px */
const SAME_SHIFT = 1e-2

/**
 * The smallest shift that brings one of the moving points onto a point of the grid or onto a fixed point, and all points
 * that are hit with it. Null if nothing is in reach.
 */
export function nearestSnap<T extends XY>(
	moving: XY[],
	fixed: T[],
	gridSpacing: number,
	maxDistance: number
): { shift: XY; snapPoints: (T | XY)[] } | null {
	const maxSquared = maxDistance * maxDistance
	let shift: XY = null
	let squared = Infinity
	let snapPoints: (T | XY)[] = []

	const compare = (from: XY, to: T | XY) => {
		const x = to.x - from.x
		const y = to.y - from.y
		if (shift && Math.abs(shift.x - x) < SAME_SHIFT && Math.abs(shift.y - y) < SAME_SHIFT) {
			snapPoints.push(to)
			return
		}
		const newSquared = x * x + y * y
		if (newSquared <= squared && newSquared <= maxSquared) {
			squared = newSquared
			shift = { x, y }
			snapPoints = [to]
		}
	}
	// no point further away can change the result, also not as one more point with the same shift
	const reach = () => Math.min(maxDistance, Math.sqrt(squared)) + 2 * SAME_SHIFT

	for (const point of moving) {
		compare(point, {
			x: Math.round(point.x / gridSpacing) * gridSpacing,
			y: Math.round(point.y / gridSpacing) * gridSpacing,
		})
	}

	// The fixed points are sorted into square cells as large as the reach, so only 3x3 cells have to be searched. This is
	// done for each move, because the reach is much smaller if the grid is near, and depends on the zoom.
	const cellSize = reach()
	const cellOf = (value: number) => Math.floor(value / cellSize)
	const cellKey = (column: number, row: number) => column * 2 ** 26 + row
	const cells = new Map<number, number[]>()
	fixed.forEach((point, index) => {
		const key = cellKey(cellOf(point.x), cellOf(point.y))
		const cell = cells.get(key)
		if (cell) cell.push(index)
		else cells.set(key, [index])
	})

	for (const point of moving) {
		const reachSquared = reach() ** 2
		const near: number[] = []
		const column = cellOf(point.x)
		const row = cellOf(point.y)
		for (let i = column - 1; i <= column + 1; i++) {
			for (let j = row - 1; j <= row + 1; j++) {
				for (const index of cells.get(cellKey(i, j)) ?? []) {
					const x = fixed[index].x - point.x
					const y = fixed[index].y - point.y
					if (x * x + y * y <= reachSquared) near.push(index)
				}
			}
		}
		// the last one of several with the same distance wins, so the order matters
		near.sort((a, b) => a - b)
		for (const index of near) compare(point, fixed[index])
	}

	return shift && { shift, snapPoints }
}
