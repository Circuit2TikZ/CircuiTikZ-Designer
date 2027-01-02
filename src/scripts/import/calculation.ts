import { UNIT_PT } from "../ctikz/optstore.ts"

/** The functions of pgfmath that are likely in a drawing. Angles are in degrees. */
const FUNCTIONS: Record<string, (...args: number[]) => number> = {
	sin: (x) => Math.sin((x * Math.PI) / 180),
	cos: (x) => Math.cos((x * Math.PI) / 180),
	tan: (x) => Math.tan((x * Math.PI) / 180),
	asin: (x) => (Math.asin(x) * 180) / Math.PI,
	acos: (x) => (Math.acos(x) * 180) / Math.PI,
	atan: (x) => (Math.atan(x) * 180) / Math.PI,
	atan2: (y, x) => (Math.atan2(y, x) * 180) / Math.PI,
	sqrt: Math.sqrt,
	abs: Math.abs,
	exp: Math.exp,
	ln: Math.log,
	pow: Math.pow,
	mod: (a, b) => a % b,
	min: Math.min,
	max: Math.max,
	int: Math.trunc,
	floor: Math.floor,
	ceil: Math.ceil,
	veclen: Math.hypot,
}

const TOKEN = /\s*(?:((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([a-z][a-z\d]*)|([-+*/^(),]))/iy

/**
 * The result of a calculation as pgfmath has it: `1+1`, `2*1.5cm`, `sin(90)`. As there, a number without a unit counts as pt
 * as soon as another one has a unit. The result is in the first unit.
 *
 * @returns undefined if it can't be read
 */
export function calculate(text: string): { value: number; unit?: string } | undefined {
	const tokens: string[] = []
	TOKEN.lastIndex = 0
	const source = text.trim()
	while (TOKEN.lastIndex < source.length) {
		const match = TOKEN.exec(source)
		if (!match) return undefined
		tokens.push(match[0].trim())
	}

	let position = 0
	let unit: string | undefined
	const next = (...expected: string[]): string | undefined =>
		expected.includes(tokens[position]) ? tokens[position++] : undefined

	const sum = (): number => {
		let value = product()
		for (let sign = next("+", "-"); sign; sign = next("+", "-")) {
			value += sign === "+" ? product() : -product()
		}
		return value
	}
	const product = (): number => {
		let value = signed()
		for (let sign = next("*", "/"); sign; sign = next("*", "/")) {
			value = sign === "*" ? value * signed() : value / signed()
		}
		return value
	}
	// -2^2 is -4
	const signed = (): number => {
		const sign = next("+", "-")
		if (sign) return sign === "-" ? -signed() : signed()
		let value = operand()
		// 2^3^2 is (2^3)^2
		while (next("^")) value = value ** (next("-") ? -operand() : operand())
		return value
	}
	// what can't be read is NaN, and so is the result
	const operand = (): number => {
		const token = tokens[position++] ?? ""
		if (token === "(") {
			const value = sum()
			return next(")") ? value : NaN
		}
		if (token === "pi") return Math.PI
		if (Object.hasOwn(FUNCTIONS, token)) {
			if (!next("(")) return NaN
			const args = [sum()]
			while (next(",")) args.push(sum())
			return next(")") ? FUNCTIONS[token](...args) : NaN
		}
		const number = /^[\d.]/.test(token) ? Number(token) : NaN
		if (!Object.hasOwn(UNIT_PT, tokens[position] ?? "")) return number
		const own = tokens[position++]
		unit ??= own
		return number * UNIT_PT[own]
	}

	const value = sum()
	if (position !== tokens.length || !Number.isFinite(value)) return undefined
	// without the noise of cos(60) = 0.5000000000000001
	return { value: Number((unit ? value / UNIT_PT[unit] : value).toFixed(9)), unit }
}
