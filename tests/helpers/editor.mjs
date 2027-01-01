import { Editor } from "../../src/scripts/editor/editor.ts"

const around = (boxes) => ({
	min: { x: Math.min(...boxes.map(({ min }) => min.x)), y: Math.min(...boxes.map(({ min }) => min.y)) },
	max: { x: Math.max(...boxes.map(({ max }) => max.x)), y: Math.max(...boxes.map(({ max }) => max.y)) },
})

/** Only as exact as the tests need it: without the rotation, and a node is 10 wide and high */
function boundsOf({ members, points, position, size = { x: 10, y: 10 } }) {
	if (members) return around(members.map(boundsOf))
	if (points) return around(points.map((point) => ({ min: point, max: point })))
	return {
		min: { x: position.x - size.x / 2, y: position.y - size.y / 2 },
		max: { x: position.x + size.x / 2, y: position.y + size.y / 2 },
	}
}

/** An editor without a browser: every formula has the same size */
export function createEditor() {
	const editor = new Editor({
		formula: () => ({ width: 10, height: 7, depth: 0 }),
		bounds: (id) => boundsOf(editor.document.get(id)),
	})
	return editor
}
