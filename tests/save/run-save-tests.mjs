#!/usr/bin/env node
/**
 * Checks for loading save files: npm run test:save (Node 24)
 *
 * saved-options-0.1.json has all components of the releases since v0.7.0 and of the development version when the table
 * in legacyOptions.ts was made: for each one the option names in the save files and the CircuiTikZ options they stood
 * for. It was collected from the symbols.svg of each release tag and is not updated anymore.
 */
import { readFileSync } from "node:fs"

const src = new URL("../../src/", import.meta.url).href
const { legacyOption, parseOption } = await import(`${src}scripts/save/legacyOptions.ts`)
const { isNewerSaveVersion, currentSaveVersion } = await import(`${src}scripts/save/saveVersion.ts`)
const { importFromJSON } = await import(`${src}scripts/import/jsonImporter.ts`)
const { OPTIONS } = await import(`${src}generated/ctikz/options.ts`)
const { MainController } = await import("../import/internal-stub.mjs")

let passes = 0
const failures = []
const check = (condition, label) => (condition ? passes++ : failures.push(label))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const isKnown = (key) =>
	["/tikz/circuitikz/", "/tikz/"].some((path) => OPTIONS.handlers[path + key]) || Object.hasOwn(OPTIONS.params, key)

// --- Components and options of the releases
const saved = JSON.parse(readFileSync(new URL("./saved-options-0.1.json", import.meta.url), "utf8"))
const symbols = new Map(MainController.instance.symbols.map((symbol) => [symbol.tikzName, symbol]))
// CircuiTikZ draws these like without the option, so the app doesn't offer them anymore
const NO_EFFECT = new Set(["pigfetebulk: solderdot"])
for (const [id, options] of Object.entries(saved)) {
	const symbol = symbols.get(id)
	check(symbol, `component ${id} exists`)
	const offered = [symbol?.possibleOptions, symbol?.possibleEnumOptions.map((choice) => choice.options)].flat(2)
	for (const [name, meaning] of Object.entries(options)) {
		// for the mixer, the app now has "box", which does the same in CircuiTikZ
		const expected = parseOption(id === "mixer" && meaning === "boxed" ? "box" : meaning)
		const option = legacyOption(id, name)
		check(same(option, expected), `${id}: "${name}" is ${JSON.stringify(option)}, not ${JSON.stringify(expected)}`)
		check(isKnown(option[0]), `${id}: CircuiTikZ has no key "${option[0]}"`)
		if (NO_EFFECT.has(`${id}: ${name}`)) continue
		check(
			offered.some((o) => same(parseOption(o.name), option)),
			`${id}: the app has no option for "${name}"`
		)
	}
}

// --- The names that the app writes today have to be in the table, too, as long as it writes version 0.1
for (const [id, symbol] of symbols) {
	for (const option of [symbol.possibleOptions, symbol.possibleEnumOptions.map((c) => c.options)].flat(2)) {
		const name = option.displayName ?? option.name
		check(
			same(legacyOption(id, name), parseOption(option.name)),
			`${id}: the label "${name}" is not in legacyOptions.ts`
		)
	}
}

// --- Versions
const load = (data) => importFromJSON(JSON.stringify(data))
const wire = { type: "wire" }
const codes = (result) => result.diagnostics.map((d) => `${d.severity} ${d.code}`)
check(same(codes(load({ version: currentSaveVersion, components: [wire] })), []), "a current file has no messages")
for (const [data, code] of [
	[[wire], "legacy-format"],
	[[], "legacy-format"],
	[{ version: 99, components: [wire] }, "newer-version"],
	[{ version: "99.1", components: [wire] }, "newer-version"],
	[{ version: 99 }, "newer-version"],
]) {
	const result = load(data)
	check(
		!result.success && result.components.length === 0 && same(codes(result), [`error ${code}`]),
		`${JSON.stringify(data)} is refused with ${code}, got ${codes(result)}`
	)
}
check(load({ components: [wire] }).components.length === 1, "a file without version, but with components, is read")
check(!isNewerSaveVersion(undefined) && !isNewerSaveVersion(currentSaveVersion), "only newer versions are newer")

for (const failure of failures) console.log(`  ✗ ${failure}`)
console.log(`${passes} passed, ${failures.length} failed`)
if (failures.length > 0) process.exit(1)
