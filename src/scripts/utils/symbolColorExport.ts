import * as SVG from "@svgdotjs/svg.js"
import { defaultFill, defaultStroke } from "../internal"

/**
 * The color variables of the symbols and their defaults, as in :root in styles.scss. The theme defaults stay
 * variables, the export replaces them with the colors of the export mode (see ExportController.renderSVG).
 */
const symbolColorDefaults: Record<string, string> = {
	"--stroke-color": defaultStroke,
	"--fill-color": "none",
	"--background-color": defaultFill,
	"--bodydiode-fill": "none",
}

const variablePattern = /var\((--[\w-]+)(?:,[^)]*)?\)/g

type SymbolGroup = {
	copyID: string
	values: Map<string, string>
	uses: SVGUseElement[]
}

/**
 * Replaces the color variables of the symbols in an SVG export with their values, so the export doesn't depend on CSS
 * variables, which many programs don't support.
 *
 * The `<use>` elements of a symbol are grouped by the values of the variables which the symbol references. A group with
 * one `<use>` is replaced by the drawing itself. A group with several gets its own copy of the symbol, named
 * "<symbol id>_group<n>" (the symbol converter makes sure that no symbol is named like this).
 *
 * @param elements the exported components, not yet in the document
 * @param defs the referenced elements by id, as collected by CircuitComponent.toSVG. The symbols in it are replaced by
 * their copies
 */
export function resolveSymbolColors(elements: SVG.Element[], defs: Map<string, SVG.Element>) {
	const groupsBySymbol = new Map<string, Map<string, SymbolGroup>>()
	const variablesBySymbol = new Map<string, string[]>()

	for (const element of elements) {
		for (const use of Array.from(element.node.querySelectorAll("use"))) {
			const id = hrefOf(use)?.replace(/^#/, "")
			const symbol = defs.get(id)?.node
			// other <use> elements reference e.g. the glyphs of labels
			if (!(symbol instanceof SVGSymbolElement)) {
				continue
			}

			let variables = variablesBySymbol.get(id)
			if (!variables) {
				variables = Object.keys(symbolColorDefaults).filter((variable) =>
					symbol.outerHTML.includes(`var(${variable}`)
				)
				variablesBySymbol.set(id, variables)
			}

			const values = new Map(variables.map((variable) => [variable, resolveVariable(use, variable)]))
			const key = JSON.stringify(Array.from(values))

			let groups = groupsBySymbol.get(id)
			if (!groups) {
				groups = new Map()
				groupsBySymbol.set(id, groups)
			}
			let group = groups.get(key)
			if (!group) {
				// numbered in the order of the first use, so the same drawing always gives the same export
				group = { copyID: `${id}_group${groups.size}`, values, uses: [] }
				groups.set(key, group)
			}
			group.uses.push(use)
		}
	}

	for (const [id, groups] of groupsBySymbol) {
		const symbol = defs.get(id).node as SVGSymbolElement
		defs.delete(id)

		for (const group of groups.values()) {
			const copy = symbol.cloneNode(true) as SVGSymbolElement
			copy.id = group.copyID
			replaceVariables(copy, group.values)
			renameInnerIDs(copy, group.copyID)

			for (const use of group.uses) {
				for (const variable of Object.keys(symbolColorDefaults)) {
					use.style.removeProperty(variable)
				}
				if (!use.getAttribute("style")) {
					use.removeAttribute("style")
				}
			}

			if (group.uses.length == 1) {
				inline(group.uses[0], copy)
			} else {
				for (const use of group.uses) {
					setHref(use, group.copyID)
				}
				defs.set(group.copyID, new SVG.Element(copy))
			}
		}
	}
}

/**
 * Replaces the color variables of drawings which are part of the component itself instead of a symbol (nodes drawn with
 * the generated code). Has to run after resolveSymbolColors, as it removes the variables from all elements.
 */
export function resolveDrawingColors(elements: SVG.Element[]) {
	for (const element of elements) {
		for (const path of Array.from(element.node.querySelectorAll<SVGElement>("path"))) {
			for (const attribute of ["fill", "stroke"]) {
				const value = path.getAttribute(attribute)
				if (value?.includes("var(")) {
					path.setAttribute(
						attribute,
						value.replace(variablePattern, (match, name: string) =>
							name in symbolColorDefaults ? resolveVariable(path, name) : match
						)
					)
				}
			}
		}

		for (const styled of Array.from(element.node.querySelectorAll<SVGElement>("[style]"))) {
			for (const variable of Object.keys(symbolColorDefaults)) {
				styled.style.removeProperty(variable)
			}
			if (!styled.getAttribute("style")) {
				styled.removeAttribute("style")
			}
		}
	}
}

/**
 * The value of a color variable at a `<use>` or a path: set on itself or inherited from an exported ancestor, else the default.
 * A value which references another variable (e.g. a solid body diode, which is filled with the stroke color) is
 * resolved at the same `<use>`.
 */
function resolveVariable(use: SVGElement, variable: string): string {
	let value: string = null
	for (let element: Element = use; element && !value; element = element.parentElement) {
		if (element instanceof SVGElement || element instanceof HTMLElement) {
			value = element.style.getPropertyValue(variable).trim() || null
		}
	}
	value ??= symbolColorDefaults[variable]
	return value.replace(variablePattern, (match, name: string) =>
		name in symbolColorDefaults && name != variable ? resolveVariable(use, name) : match
	)
}

/** Replaces the color variables in the attributes of an element and its children with their values. */
function replaceVariables(element: Element, values: Map<string, string>) {
	for (const node of [element, ...Array.from(element.querySelectorAll("*"))]) {
		for (const attribute of Array.from(node.attributes)) {
			if (attribute.value.includes("var(")) {
				attribute.value = attribute.value.replace(variablePattern, (match, name: string) => {
					return values.get(name) ?? match
				})
			}
		}
	}
}

/**
 * Gives the elements with an id inside a copy of a symbol (e.g. clipping paths) new ids "<copy id>-<k>", since a
 * symbol can be copied several times. References to them are changed accordingly.
 */
function renameInnerIDs(copy: Element, copyID: string) {
	const renamed = new Map<string, string>()
	copy.querySelectorAll("[id]").forEach((element, index) => {
		const newID = `${copyID}-${index}`
		renamed.set(element.id, newID)
		element.id = newID
	})
	if (renamed.size == 0) {
		return
	}

	for (const node of Array.from(copy.querySelectorAll("*"))) {
		for (const attribute of Array.from(node.attributes)) {
			if (attribute.localName == "href" && attribute.value.startsWith("#")) {
				attribute.value = "#" + (renamed.get(attribute.value.slice(1)) ?? attribute.value.slice(1))
			} else if (attribute.value.includes("url(#")) {
				attribute.value = attribute.value.replace(/url\(#([^)]+)\)/g, (match, id: string) =>
					renamed.has(id) ? `url(#${renamed.get(id)})` : match
				)
			}
		}
	}
}

/**
 * Replaces a `<use>` with a group, which contains the drawing of the symbol and keeps the attributes of the `<use>`.
 * Symbols have no viewBox and no size, so their drawing is only moved by x and y.
 */
function inline(use: SVGUseElement, symbol: SVGSymbolElement) {
	const group = document.createElementNS(SVG.namespaces.svg, "g")
	for (const attribute of Array.from(use.attributes)) {
		if (!["href", "x", "y", "width", "height"].includes(attribute.localName)) {
			group.setAttribute(attribute.name, attribute.value)
		}
	}

	const x = Number.parseFloat(use.getAttribute("x") ?? "0")
	const y = Number.parseFloat(use.getAttribute("y") ?? "0")
	if (x != 0 || y != 0) {
		group.setAttribute("transform", `${use.getAttribute("transform") ?? ""} translate(${x} ${y})`.trim())
	}

	group.append(...Array.from(symbol.childNodes))
	use.replaceWith(group)
}

function hrefOf(use: SVGUseElement): string | null {
	return use.getAttribute("href") ?? use.getAttributeNS(SVG.namespaces.xlink, "href")
}

function setHref(use: SVGUseElement, id: string) {
	if (use.hasAttribute("href")) {
		use.setAttribute("href", "#" + id)
	}
	if (use.hasAttributeNS(SVG.namespaces.xlink, "href")) {
		use.setAttributeNS(SVG.namespaces.xlink, "xlink:href", "#" + id)
	}
}
