// The formulas of a circuit can be from someone else, and TeX commands such as \style, \cssId and \href reach the page

/** Functions in CSS and SVG that only calculate. Others can load something, e.g. `url(…)` and `image-set(…)`. */
const SAFE_FUNCTION =
	/\b(?:rgba?|hsla?|calc|matrix|rotate|rotate[XYZ]|scale|scale[XY]|skew|skew[XY]|translate|translate[XY])\([^()]*\)/gi

/** Every other function is refused, also unknown ones and escaped names such as `u\72l(…)` */
const isSafeValue = (value: string) => !value.replace(SAFE_FUNCTION, "").includes("(")

/**
 * Removes what could load something from another server, run code or be mistaken for a part of the page from the SVG of
 * a formula. To be called before it is in the page.
 */
export function cleanFormula(svg: SVGSVGElement) {
	for (const element of [svg, ...svg.querySelectorAll<SVGElement>("*")]) {
		const { style } = element
		for (const property of [...style]) {
			if (!isSafeValue(style.getPropertyValue(property))) style.removeProperty(property)
		}
		for (const attribute of [...element.attributes]) {
			if (!isAllowed(element, attribute)) element.removeAttributeNode(attribute)
		}
	}
}

function isAllowed(element: Element, { name, value }: Attr): boolean {
	if (/^(on|class$)/i.test(name)) return false
	// only the glyphs are referenced
	if (name === "id") return element.closest("defs") !== null
	// links to other pages, see `keepLinksInApp`
	if (/(^|:)href$/i.test(name) && element.localName === "a") return /^(https?:|mailto:)/i.test(value)
	return isSafeValue(value)
}

/** Links in formulas are for the exported SVG: here, a click on one would leave the app */
export function keepLinksInApp(canvas: SVGSVGElement) {
	for (const type of ["click", "auxclick", "dragstart"]) {
		canvas.addEventListener(type, (event) => {
			if ((event.target as Element).closest("a")) event.preventDefault()
		})
	}
}
