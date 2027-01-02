import { pinTextAsFormula } from "../ctikz/pinLabels"
import { type TypesetText, transformPath } from "../ctikz/texts"
import { textToSVG } from "./textHelper"

/**
 * Typesets a text which the user entered, e.g. the label of a pin, as outlines like those of CircuiTikZ's own texts. So it
 * is drawn, colored, scaled and exported like the rest of the symbol. What MathJax doesn't understand is shown as it is.
 */
export function typesetText(text: string, fontSize: number): TypesetText {
	if (text === "") {
		return { w: 0, h: 0, d: 0, path: "" }
	}
	try {
		return typesetFormula(pinTextAsFormula(text), fontSize)
	} catch {
		return plainText(text, fontSize)
	}
}

/** With the font of the texts, which has more characters than MathJax. The origin is the start of the baseline. */
function plainText(text: string, fontSize: number): TypesetText {
	const metrics = textToSVG.getMetrics(text, { fontSize, anchor: "left baseline" })
	const path = textToSVG.getD(text, { fontSize, anchor: "left baseline" })
	return { w: metrics.width, h: 0.7 * fontSize, d: 0.2 * fontSize, path: transformPath(path, [1, 0, 0, 1, 0, 0]) }
}

function typesetFormula(formula: string, fontSize: number): TypesetText {
	// @ts-ignore
	const mathJax = window.MathJax
	mathJax.texReset()
	const svg: SVGSVGElement = mathJax.tex2svg(formula, { display: false }).querySelector("svg")
	if (svg.querySelector("[data-mml-node=merror]")) {
		throw new Error(`MathJax can't read ${formula}`)
	}
	const [, y, width, height] = viewBoxOf(svg)
	// 1000 units are the font size
	const scale = fontSize / 1000
	const path = transformPath(collectOutlines(svg, svg), [scale, 0, 0, scale, 0, 0])
	return { w: width * scale, h: -y * scale, d: (y + height) * scale, path }
}

/** The outlines of everything in an element, in its coordinates */
function collectOutlines(element: Element, svg: SVGSVGElement): string {
	let path = outlinesOf(element, svg)
	for (const child of element.children) {
		if (child.tagName === "defs") {
			continue
		}
		let inner = collectOutlines(child, svg)
		if (child.tagName === "svg") {
			// Long lines and braces have straight pieces that are too long and cropped
			const [x, y, w, h] = viewBoxOf(child)
			const crop = (value: string, start: number, size: number) =>
				Math.min(Math.max(Number(value), start), start + size)
			inner = inner.replace(
				/([-\d.]+) ([-\d.]+)/g,
				(_, px: string, py: string) => `${crop(px, x, w)} ${crop(py, y, h)}`
			)
		}
		const { a, b, c, d, e, f } = childMatrix(child)
		path += transformPath(inner, [a, b, c, d, e, f])
	}
	return path
}

const viewBoxOf = (svg: Element) => (svg.getAttribute("viewBox") ?? "0 0 1 1").split(/\s+/).map(Number)

function childMatrix(element: Element): DOMMatrix {
	const matrix = new DOMMatrix()
	const number = (name: string) => parseFloat(element.getAttribute(name) ?? "0")
	for (const [, name, args] of (element.getAttribute("transform") ?? "").matchAll(/(\w+)\(([^)]*)\)/g)) {
		const [a, b = name === "scale" ? a : 0, ...rest] = args.split(/[\s,]+/).map(Number)
		if (name === "translate") matrix.translateSelf(a, b)
		else if (name === "scale") matrix.scaleSelf(a, b)
		else if (name === "matrix") matrix.multiplySelf(new DOMMatrix([a, b, ...rest]))
	}
	if (element.tagName === "svg") {
		const [x, y, w, h] = viewBoxOf(element)
		matrix.translateSelf(number("x"), number("y"))
		matrix.scaleSelf(number("width") / w, number("height") / h).translateSelf(-x, -y)
	}
	return matrix
}

/** The outlines of a single element of MathJax's SVG as path data */
function outlinesOf(element: Element, svg: SVGSVGElement): string {
	const number = (name: string) => parseFloat(element.getAttribute(name) ?? "0")
	switch (element.tagName) {
		case "path":
			return element.getAttribute("d") ?? ""
		case "use": {
			const id = (element.getAttribute("href") ?? element.getAttribute("xlink:href")).slice(1)
			return svg.querySelector(`[id="${id}"]`).getAttribute("d") ?? ""
		}
		case "rect": {
			const [x, y, right, bottom] = [
				number("x"),
				number("y"),
				number("x") + number("width"),
				number("y") + number("height"),
			]
			return `M${x} ${y}L${right} ${y}L${right} ${bottom}L${x} ${bottom}Z`
		}
		case "text":
			// a character that MathJax's font doesn't have
			return textToSVG.getD(element.textContent, { fontSize: number("font-size"), anchor: "left baseline" })
	}
	return ""
}
