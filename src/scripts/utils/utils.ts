export { defaultFill, defaultStroke } from "../model/color"

/**
 * Clamps a value between a minimum and maximum value.
 * @param value The value to clamp
 * @param min The minimum value
 * @param max The maximum value
 */
export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value))
}

export function memorySizeOf(obj) {
	var bytes = 0

	function sizeOf(obj) {
		if (obj !== null && obj !== undefined) {
			switch (typeof obj) {
				case "number":
					bytes += 8
					break
				case "string":
					bytes += obj.length * 2
					break
				case "boolean":
					bytes += 4
					break
				case "object":
					var objClass = Object.prototype.toString.call(obj).slice(8, -1)
					if (objClass === "Object" || objClass === "Array") {
						for (var key in obj) {
							if (!obj.hasOwnProperty(key)) continue
							sizeOf(obj[key])
						}
					} else bytes += obj.toString().length * 2
					break
			}
		}
		return bytes
	}
	return sizeOf(obj)
}
