/** `to[R, name=A]`: the anchors of (A), and (Astart) and (Aend), for the rest of the path and later ones */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { transformTikz } = await import(`${src}scripts/import/tikzTransformer.ts`)

const PX = 96 / 2.54
/** The first point of the last wire, in cm */
function startOf(code) {
	const { components, diagnostics } = transformTikz(code)
	assert.deepEqual(diagnostics, [], code)
	const { type, points } = components.at(-1)
	assert.equal(type, "wire")
	return [points[0].x / PX, -points[0].y / PX]
}
function assertNear(actual, expected, message) {
	assert.ok(
		actual.every((x, i) => Math.abs(x - expected[i]) < 1e-3),
		`${message}: ${actual} instead of ${expected}`
	)
}

test("the points match LaTeX", () => {
	// written by CircuiTikZ 1.8.7
	for (const [options, anchor, point] of [
		["european potentiometer", "wiper", [1.1894, 1.4659]],
		["european potentiometer, mirror", "wiper", [1.8106, 0.5341]],
		["R", "north", [1.3835, 1.1747]],
		["R", "left", [1.0341, 0.6894]],
		["R, bipoles/length=2.1cm", "north east", [2.0242, 1.728]],
		["twoport", "30", [1.7758, 1.5579]],
		["twoport, invert", "30", [0.8789, 0.96]],
	]) {
		const code = `\\draw (0,0) to[${options}, name=A] (3,2);\n\\draw (A.${anchor}) -- (5,5);`
		assertNear(startOf(code), point, `${options}: ${anchor}`)
	}
})

test("the name can be used in the same path", () => {
	const code = "\\draw (0,0) to[european potentiometer, name=P] (4,0) (P.wiper) -- (3,3);"
	assertNear(
		startOf(code),
		startOf("\\draw (0,0) to[european potentiometer, name=P] (4,0);\\draw (P.wiper) -- (3,3);"),
		"wiper"
	)
})

test("the ends and the middle", () => {
	const draw = (kind) => `\\draw (1,0) to[${kind}, name=A] (3,2);`
	for (const kind of ["R", "short", "open"]) {
		assertNear(startOf(`${draw(kind)}\\draw (Astart) -- (5,5);`), [1, 0], kind)
		assertNear(startOf(`${draw(kind)}\\draw (Aend) -- (5,5);`), [3, 2], kind)
		// a line from the symbol itself starts at its border
		const fromName = startOf(`${draw(kind)}\\draw (A) -- (5,5);`)
		if (kind === "R") assert(Math.hypot(fromName[0] - 2, fromName[1] - 1) > 0.2)
		else assertNear(fromName, [2, 1], kind)
		assertNear(startOf(`${draw(kind)}\\draw (A.center) -- (5,5);`), [2, 1], kind)
	}
})

test("an angle is an anchor, too", () => {
	const later = (code, anchor) => startOf(`${code}\\draw (A.${anchor}) -- (5,5);`)
	const mixer = "\\node[mixer] (A) at (1,1) {};"
	assertNear(later(mixer, "90"), later(mixer, "north"), "90")
	assertNear(later(mixer, "-180"), later(mixer, "west"), "-180")
	// in CircuiTikZ, transistors have no border
	assertNear(later("\\node[nmos] (A) at (1,1) {};", "30"), [1, 1], "nmos")
})

test("an unknown anchor is reported", () => {
	const { diagnostics } = transformTikz("\\draw (0,0) to[R, name=A] (4,0);\\draw (A.wiper) -- (3,3);")
	assert.deepEqual(
		diagnostics.map(({ code }) => code),
		["transform-unknown-anchor"]
	)
})
