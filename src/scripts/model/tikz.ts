// Puts TikZ code together from its parts

import { tikzColor } from "./color.ts"
import { tikzCoordinate, type Vector } from "./values.ts"

export type TikzNodeCommand = {
	options: string[]
	name?: string
	/** TikZ code, or a point of the canvas */
	position?: string | Vector
	content?: string
	additionalNodes: TikzNodeCommand[]
}

export type CircuitikzTo = {
	options: string[]
	name?: string
}

export type TikzPathCommand = {
	options: string[]
	coordinates: (string | Vector)[]
	connectors: (string | CircuitikzTo)[]
	additionalNodes: TikzNodeCommand[]
}

/** What the TikZ code of a component needs from the rest of the export */
export interface TikzContext {
	/** A name that no component has, to refer to a component without a name of its own */
	createName(prefix: string): string
}

export function buildTikzStringFromNodeCommand(command: TikzNodeCommand): string {
	return "\\" + convertNodeCommand(command) + ";"
}

function convertNodeCommand(command: TikzNodeCommand): string {
	let outputString: string[] = ["node"]

	if (command.options.length > 0) {
		outputString.push("[" + command.options.join(", ") + "]")
	}

	if (command.name) {
		outputString.push("(" + command.name + ")")
	}
	outputString.push(" at ")
	outputString.push(coordToString(command.position ?? ""))
	outputString.push("{" + (command.content ?? "") + "}")

	for (const additionalCommand of command.additionalNodes) {
		outputString.push(" " + convertNodeCommand(additionalCommand))
	}

	return outputString.join("")
}

export function buildTikzStringFromPathCommand(command: TikzPathCommand): string {
	return "\\" + convertPathCommand(command) + ";"
}

function convertPathCommand(command: TikzPathCommand): string {
	if (command.coordinates.length !== command.connectors.length + 1) {
		throw new Error(
			"Building path command failed! Number of coordinates has to be one more than number of coordinate connectors"
		)
	}
	if (command.coordinates.length < 2) {
		throw new Error("Building path command failed! Number of coordinates has to be at least 2")
	}
	let outputString: string[] = []
	let drawIndex = command.options.indexOf("draw")
	if (drawIndex >= 0) {
		outputString.push("draw")
		command.options.splice(drawIndex, 1)
	} else {
		outputString.push("path")
	}

	if (command.options.length > 0) {
		outputString.push("[" + command.options.join(", ") + "]")
	}

	for (let index = 0; index < command.connectors.length; index++) {
		const coordinate = command.coordinates[index]
		const connector = command.connectors[index]

		outputString.push(" " + coordToString(coordinate))
		if (typeof connector == "string") {
			outputString.push(" " + connector)
		} else {
			outputString.push(" " + buildCircuitikzTo(connector))
		}
	}

	outputString.push(" " + coordToString(command.coordinates.at(-1)!))

	for (const additionalCommand of command.additionalNodes) {
		// check that additionalCommand is not null
		if (additionalCommand) {
			outputString.push(" " + convertNodeCommand(additionalCommand))
		}
	}

	return outputString.join("")
}

/** A formula as the value of an option. A comma or bracket in it would end the option without braces. */
export function tikzMath(formula: string): string {
	return /[,[\]]/.test(formula) ? `{$${formula}$}` : `$${formula}$`
}

function coordToString(coord: string | Vector) {
	if (typeof coord == "string") {
		return coord
	} else {
		return `(${tikzCoordinate(coord)})`
	}
}

function buildCircuitikzTo(command: CircuitikzTo): string {
	let outputString: string[] = [...command.options]

	if (command.name) {
		outputString.push("name=" + command.name)
	}

	return "to[" + outputString.join(", ") + "]"
}

/** A formula with a color of its own, if it has one */
export function coloredTikz(content: string, color: string | null): string {
	return color === null ? content : `\\textcolor${tikzColor(color)}{${content}}`
}
