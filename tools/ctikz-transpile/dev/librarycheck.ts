// usage: node dev/librarycheck.ts
// Compares the generated component list with the one of tools/symbol-convert (nodes.jsonc, paths.jsonc), which it replaces.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { LIBRARY } from "../../../src/generated/ctikz/library.ts"
import { pinsOf } from "../../../src/scripts/ctikz/library.ts"

const read = (file: string) =>
	JSON.parse(
		readFileSync(join(import.meta.dirname, "../../symbol-convert", file), "utf8")
			.replace(/\/\/.*$/gm, "")
			.replace(/,(\s*[}\]])/g, "$1")
	)
interface OldOption {
	name: string
	displayName?: string
	addPins?: string[]
	subPins?: string[]
	enumOptions?: OldOption[]
	selectNone?: boolean
}
const old: any[] = [
	...read("nodes.jsonc").nodes.map((c: any) => ({ ...c, type: "node", id: c.name })),
	...read("paths.jsonc").paths.map((c: any) => ({ ...c, type: "path", id: c.drawName })),
]
const ids = new Set(old.map((c) => c.id))
const differences = new Map<string, string[]>()
const report = (what: string, detail: string) => differences.set(what, [...(differences.get(what) ?? []), detail])
const sorted = (list: string[]) => [...list].sort().join(", ")

for (const c of LIBRARY) if (!ids.has(c.id)) report("only in the new list", c.id)
for (const before of old) {
	const now = LIBRARY.find((c) => c.id === before.id && c.type === before.type)
	if (!now) {
		report("missing", before.id)
		continue
	}
	if (now.name !== before.displayName) report("name", `${before.displayName} -> ${now.name}`)
	if (now.group !== before.groupName) report("group", `${now.id}: ${before.groupName} -> ${now.group}`)
	if (now.fillable !== (before.fillable ?? false)) report("fillable", `${now.id} -> ${now.fillable}`)
	const options: OldOption[] = before.options ?? []
	const text = (o: OldOption) => `${o.name}~${o.displayName ?? ""}`
	const plain = options.filter((o) => !o.enumOptions)
	if (plain.map(text).join() !== now.options.map(text).join())
		report(
			sorted(plain.map(text)) === sorted(now.options.map(text)) ? "order of the options" : "options",
			`${now.id}: ${plain.map((o) => o.name)} -> ${now.options.map((o) => o.name)}`
		)
	const choice = (c: OldOption) => [c.displayName, c.selectNone ?? true, ...(c.enumOptions ?? []).map(text)].join()
	const choices = now.choices.map((c) => choice({ ...c, name: "", enumOptions: c.options }))
	if (
		options
			.filter((o) => o.enumOptions)
			.map(choice)
			.join() !== choices.join()
	)
		report("choices", `${now.id}: -> ${choices}`)
	// the pins without options and with each option
	const all = options.flatMap((o) => o.enumOptions ?? [o])
	for (const option of [undefined, ...all]) {
		const pins = [...(before.pins ?? []), ...(option?.addPins ?? [])].filter((p) => !option?.subPins?.includes(p))
		const nowPins = pinsOf(now, option ? [option.name] : [])
		if (sorted(pins) !== sorted(nowPins))
			report("pins", `${now.id} [${option?.name ?? ""}]: ${sorted(pins)} -> ${sorted(nowPins)}`)
	}
}
for (const [what, details] of differences) console.log(`${what} (${details.length})\n  ${details.join("\n  ")}`)
console.log(`${LIBRARY.length} components, before ${old.length}`)
