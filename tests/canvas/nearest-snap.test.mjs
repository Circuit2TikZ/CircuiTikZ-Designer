/** The search for the nearest snap point only looks at points in reach, but has to find the same as comparing all of them */
import test from "node:test"
import assert from "node:assert/strict"

const { nearestSnap } = await import(new URL("../../src/scripts/canvas/snapping/nearestSnap.ts", import.meta.url).href)

/** Compares each moving point with each fixed one, like the app did up to v0.9 */
function compareAll(moving, fixed, gridSpacing, maxDistance) {
	const toGrid = (value) => Math.round(value / gridSpacing) * gridSpacing
	const pairs = [
		...moving.map((from) => [from, { x: toGrid(from.x), y: toGrid(from.y) }]),
		...moving.flatMap((from) => fixed.map((to) => [from, to])),
	]
	let best = null
	for (const [from, to] of pairs) {
		const shift = { x: to.x - from.x, y: to.y - from.y }
		const squared = shift.x ** 2 + shift.y ** 2
		if (best && Math.abs(best.shift.x - shift.x) < 0.01 && Math.abs(best.shift.y - shift.y) < 0.01) {
			best.snapPoints.push(to)
		} else if (squared <= (best?.squared ?? Infinity) && squared <= maxDistance ** 2) {
			best = { squared, shift, snapPoints: [to] }
		}
	}
	return best && { shift: best.shift, snapPoints: best.snapPoints }
}

/** Always the same random numbers from 0 to 1 */
function randomNumbers(seed) {
	return () => {
		seed = (seed * 48271) % 2147483647
		return seed / 2147483647
	}
}

test("the nearest snap is the same as with a comparison of all points", () => {
	const random = randomNumbers(1)
	const found = { none: 0, one: 0, several: 0 }
	for (let run = 0; run < 3000; run++) {
		// like pins: on a raster that is moved a bit, so that many distances are the same, or anywhere
		const raster = [0, 1, 7.5][run % 3]
		const size = random() < 0.5 ? 60 : 300
		const points = (n, moved) =>
			Array.from({ length: n }, () => {
				const [x, y] = [random() * size - size / 2, random() * size - size / 2]
				if (!raster) return { x, y }
				return { x: Math.round(x / raster) * raster + moved, y: Math.round(y / raster) * raster - moved }
			})
		const moving = points(1 + Math.floor(random() * 12), random() * 3)
		const fixed = points(Math.floor(random() * 60), 0)
		// a hidden grid only has the origin
		const gridSpacing = run % 2 ? 9.45 : 1e9
		const maxDistance = [2, 38, 400][Math.floor(random() * 3)]

		const expected = compareAll(moving, fixed, gridSpacing, maxDistance)
		assert.deepEqual(nearestSnap(moving, fixed, gridSpacing, maxDistance), expected, `run ${run}`)
		const hits = expected?.snapPoints.length ?? 0
		found[
			hits > 1 ? "several"
			: hits ? "one"
			: "none"
		]++
	}
	assert.ok(Math.min(...Object.values(found)) > 100, JSON.stringify(found))
})
