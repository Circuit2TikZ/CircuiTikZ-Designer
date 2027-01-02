import assert from "node:assert/strict"
import { test } from "node:test"
import { Toolbox } from "../../src/scripts/editor/toolbox.ts"

test("only one tool is active, and the old one stops first", () => {
	const log = []
	const create = (name) => ({
		name,
		start: () => log.push(`start ${name}`),
		stop: (next) => log.push(`stop ${name} for ${next.name}, active: ${tools.active.name}`),
	})
	const [select, erase] = ["select", "erase"].map(create)
	const tools = new Toolbox(select)
	const unsubscribe = tools.subscribe(({ name }) => log.push(`show ${name}`))
	tools.switchTo(select)
	tools.switchTo(erase)
	unsubscribe()
	tools.switchTo(select)
	assert.deepEqual(log, [
		"show select",
		"stop select for erase, active: erase",
		"start erase",
		"show erase",
		"stop erase for select, active: select",
		"start select",
	])
})
