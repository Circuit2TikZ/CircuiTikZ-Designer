import type { PinLabel, SetPinLabel } from "../../../ctikz/pinLabels"
import type { RowOf } from "./input"

type PinRow = RowOf<"pinLabels">

/** What is drawn at a pin */
export function labelOf({ value, inherited }: PinRow, pin: string): PinLabel {
	const { text, clock, negated } = value[pin] ?? {}
	const other = inherited(pin)
	return { text: text ?? other.text, clock: clock ?? other.clock, negated: negated ?? other.negated }
}

/** The labels with a new part of one. What is drawn anyway isn't saved, e.g. the "D" of a D flip-flop. */
export function withPart(
	{ value, pins, inherited }: PinRow,
	pin: string,
	part: keyof PinLabel,
	to: string | boolean
): Record<string, SetPinLabel> {
	const { [part]: _, ...rest } = value[pin] ?? {}
	const labels: Record<string, SetPinLabel> = {
		...value,
		[pin]: inherited(pin)[part] === to ? rest : { ...rest, [part]: to },
	}
	// In the order of the pins. Labels of others stay, they come back with their pin.
	const names = new Set([...pins, ...Object.keys(labels)])
	return Object.fromEntries(
		[...names]
			.map((name) => [name, labels[name] ?? {}] as const)
			.filter(([, label]) => Object.values(label).some((value) => value !== undefined))
	)
}
