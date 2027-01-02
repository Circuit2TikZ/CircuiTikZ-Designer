/** Calculations with the numbers and points of svg.js */

import * as SVG from "@svgdotjs/svg.js"
import { UNIT_FACTORS } from "../model/values"

declare module "@svgdotjs/svg.js" {
	interface Number {
		/** Returns a new number in another unit */
		convertToUnit(unit: "px" | "in" | "cm" | "mm" | "pt" | "pc"): Number
	}

	// All of them return a new point. Calculations with a number use it for x and y.
	interface Point {
		/** The squared distance from (0,0) */
		absSquared(): number
		/** The distance from (0,0) */
		abs(): number
		sub(other: Point | number): Point
		add(other: Point | number): Point
		/** x times x and y times y */
		mul(other: Point | number): Point
		/** x by x and y by y */
		div(other: Point | number): Point
		/** The dot product */
		dot(other: Point): number
		/** Rotates counterclockwise around `center`, or around (0,0). The angle is in degrees. */
		rotate(angle: number, center?: Point): Point
		/** Whether x and y differ by less than `eps` */
		eq(other: Point, eps?: number): boolean
	}
}

SVG.extend(SVG.Number, {
	convertToUnit(unit: "px" | "in" | "cm" | "mm" | "pt" | "pc"): SVG.Number {
		const factor = UNIT_FACTORS[this.unit || "px"]?.[unit]
		if (factor === undefined) throw new Error("Invalid unit")
		return new SVG.Number(this.value * factor, unit)
	},
})

const toPoint = (other: SVG.Point | number) => (other instanceof SVG.Point ? other : { x: other, y: other })

SVG.extend(SVG.Point, {
	absSquared(): number {
		return this.x ** 2 + this.y ** 2
	},

	abs(): number {
		return Math.sqrt(this.x ** 2 + this.y ** 2)
	},

	sub(other: SVG.Point | number): SVG.Point {
		const { x, y } = toPoint(other)
		return new SVG.Point(this.x - x, this.y - y)
	},

	add(other: SVG.Point | number): SVG.Point {
		const { x, y } = toPoint(other)
		return new SVG.Point(this.x + x, this.y + y)
	},

	mul(other: SVG.Point | number): SVG.Point {
		const { x, y } = toPoint(other)
		return new SVG.Point(this.x * x, this.y * y)
	},

	div(other: SVG.Point | number): SVG.Point {
		const { x, y } = toPoint(other)
		return new SVG.Point(this.x / x, this.y / y)
	},

	dot(other: SVG.Point): number {
		return this.x * other.x + this.y * other.y
	},

	rotate(angle: number, center?: SVG.Point): SVG.Point {
		const { x, y } = center ? this.sub(center) : this
		const radians = (Math.PI / 180) * angle
		const cos = Math.cos(radians)
		const sin = Math.sin(radians)
		const result = new SVG.Point(cos * x + sin * y, -sin * x + cos * y)
		return center ? result.add(center) : result
	},

	eq(other: SVG.Point, eps = 1e-7): boolean {
		return Math.abs(this.x - other.x) < eps && Math.abs(this.y - other.y) < eps
	},
})
