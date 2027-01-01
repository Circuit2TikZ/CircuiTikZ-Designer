/**
 * Which folder may use which: each one only the ones after it. The older code isn't in the list yet, and the new code
 * must not use it.
 */
import assert from "node:assert/strict"
import { globSync, readFileSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { test } from "node:test"

const scripts = join(import.meta.dirname, "../../src/scripts")
const LAYERS = [
	["ui", "canvas"],
	["commands"],
	["editor"],
	["state"],
	["import", "export", "save"],
	["model"],
	["ctikz"],
]
/** The folders which follow the rule completely */
const CHECKED = LAYERS.flat()
/** save/legacyOptions.ts has the type of saved options, which all folders need */
const EVERYWHERE = ["save/legacyOptions.ts"]

/** They may use each other, e.g. the import of a save file */
const FILES = ["import", "export", "save"]

const layerOf = (folder) => LAYERS.findIndex((folders) => folders.includes(folder))

test("the folders only use the ones below them", () => {
	const problems = []
	for (const folder of CHECKED) {
		for (const file of globSync(`${folder}/**/*.{ts,svelte}`, { cwd: scripts })) {
			const code = readFileSync(join(scripts, file), "utf8")
			for (const [, specifier] of code.matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]*)"/g)) {
				const target = relative(scripts, join(scripts, dirname(file), specifier))
					.split(sep)
					.join("/")
				const [targetFolder] = target.split("/")
				const isGenerated = target.startsWith("../generated/")
				const isAllowed =
					targetFolder === folder ||
					(FILES.includes(folder) && FILES.includes(targetFolder)) ||
					(layerOf(targetFolder) > layerOf(folder) && layerOf(targetFolder) >= 0)
				if (!isAllowed && !isGenerated && !EVERYWHERE.includes(target)) {
					problems.push(`${file} uses ${target}`)
				}
			}
		}
	}
	assert.deepEqual(problems, [])
})

test("features don't know each other, and the geometry doesn't know them", () => {
	const problems = []
	for (const file of globSync("{features,geometry}/*.ts", { cwd: join(scripts, "model") })) {
		const code = readFileSync(join(scripts, "model", file), "utf8")
		// the files of geometry/ may use each other
		const forbidden =
			dirname(file) === "features" ?
				/from "(\.\/[^"]*|\.\.\/kinds\/[^"]*)"/g
			:	/from "(\.\.\/(?:features|kinds)\/[^"]*)"/g
		problems.push(...[...code.matchAll(forbidden)].map(([, used]) => `${file} uses ${used}`))
	}
	assert.deepEqual(problems, [])
})
