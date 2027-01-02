import * as SVG from "@svgdotjs/svg.js"
import { Offcanvas } from "bootstrap"
import { LIBRARY, PRESETS } from "../../generated/ctikz/library"
import type { App } from "../commands/app"
import { createSymbol } from "../commands/place"
import type { LibraryComponent, LibraryPreset } from "../ctikz/library"
import { defaultStroke } from "../model/color"
import { ellipseKind } from "../model/kinds/ellipse"
import { pathLineKinds } from "../model/kinds/pathLine"
import { polygonKind } from "../model/kinds/polygon"
import { rectangleKind } from "../model/kinds/rectangle"
import { wireKind } from "../model/kinds/wire"
import { createThumbnail } from "./thumbnail"

/** Where the points of a new component are until it is placed */
const origin = { x: 0, y: 0 }

/** The library on the left. A click on a component places it. */
export function initLibrary(app: App) {
	const { placeTool, toolbox, selectTool } = app
	const leftOffcanvas: HTMLDivElement = document.getElementById("leftOffcanvas") as HTMLDivElement
	const leftOffcanvasOC = new Offcanvas(leftOffcanvas)
	document.getElementById("componentFilterInput").addEventListener("input", filterComponents)
	document.getElementById("filterRegexButton").addEventListener("click", filterComponents)

	const searchBar = document.getElementById("componentFilterInput")
	const focusSearch = () => {
		searchBar.focus()
		leftOffcanvas.removeEventListener("shown.bs.offcanvas", focusSearch)
	}
	// The search would keep the focus until the library is gone, and get the shortcuts that are pressed meanwhile. If the
	// library closes while it still opens, "shown" comes after "hide".
	leftOffcanvas.addEventListener("hide.bs.offcanvas", () => {
		leftOffcanvas.removeEventListener("shown.bs.offcanvas", focusSearch)
		searchBar.blur()
	})

	const addComponentButton: HTMLAnchorElement = document.getElementById("addComponentButton") as HTMLAnchorElement
	addComponentButton.addEventListener(
		"click",
		(ev: PointerEvent) => {
			toolbox.switchTo(selectTool)
			leftOffcanvasOC.toggle()
			if (leftOffcanvas.classList.contains("showing") && ev.pointerType !== "touch") {
				searchBar.focus()
				leftOffcanvas.addEventListener("shown.bs.offcanvas", focusSearch)
			}
		},
		{ passive: true }
	)
	const leftOffcanvasAccordion: HTMLDivElement = document.getElementById("leftOffcanvasAccordion") as HTMLDivElement

	toolbox.subscribe((active) => {
		if (active === placeTool) leftOffcanvasOC.hide()
	})

	const groupedSymbols = Map.groupBy(LIBRARY as LibraryComponent[], ({ group }) => group || "Unsorted components")

	addShapes(app, leftOffcanvasAccordion)

	for (const [groupName, symbols] of groupedSymbols.entries()) {
		const collapseGroupID = "collapseGroup-" + groupName.replace(/[^\d\w\-\_]+/gi, "-")

		const accordionGroup = leftOffcanvasAccordion.appendChild(document.createElement("div"))
		accordionGroup.classList.add("accordion-item")

		const accordionItemHeader = accordionGroup.appendChild(document.createElement("h2"))
		accordionItemHeader.classList.add("accordion-header")

		const accordionItemButton = accordionItemHeader.appendChild(document.createElement("button"))
		accordionItemButton.classList.add("accordion-button", "collapsed")
		accordionItemButton.innerText = groupName
		accordionItemButton.setAttribute("aria-controls", collapseGroupID)
		accordionItemButton.setAttribute("aria-expanded", "false")
		accordionItemButton.setAttribute("data-bs-target", "#" + collapseGroupID)
		accordionItemButton.setAttribute("data-bs-toggle", "collapse")
		accordionItemButton.type = "button"

		const accordionItemCollapse = accordionGroup.appendChild(document.createElement("div"))
		accordionItemCollapse.classList.add("accordion-collapse", "collapse")
		accordionItemCollapse.id = collapseGroupID
		accordionItemCollapse.setAttribute("data-bs-parent", "#leftOffcanvasAccordion")

		const accordionItemBody = accordionItemCollapse.appendChild(document.createElement("div"))
		accordionItemBody.classList.add("accordion-body", "iconLibAccordionBody")

		const buttons = symbols.flatMap((symbol): [LibraryComponent, LibraryPreset?][] => [
			[symbol],
			...PRESETS.filter(({ id }) => id === symbol.id).map((preset): [LibraryComponent, LibraryPreset] => [
				symbol,
				preset,
			]),
		])
		for (const [symbol, preset] of buttons) {
			const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
			addButton.classList.add("libComponent")
			addButton.setAttribute(
				"searchData",
				// each label once: the search finds letters that are far apart
				[
					...new Set([
						symbol.id,
						symbol.type,
						...[...symbol.options, ...symbol.choices.flatMap((choice) => choice.options)].map(
							(option) => option.displayName ?? option.name
						),
					]),
				].join(" ")
			)
			addButton.ariaRoleDescription = "button"
			addButton.title = preset?.name ?? (symbol.name || symbol.id)

			const listener = (ev: MouseEvent) => {
				ev.preventDefault()
				placeTool.place(() => createSymbol(symbol, preset))
			}

			addButton.addEventListener("mouseup", listener)
			addButton.addEventListener("touchstart", listener, { passive: false })

			createThumbnail(symbol, preset).addTo(addButton)
		}
	}
}

function addShapes({ placeTool }: App, leftOffcanvasAccordion: HTMLDivElement) {
	// Add shapes accordion area
	let groupName = "Basic"
	const collapseGroupID = "collapseGroup-" + groupName.replace(/[^\d\w\-\_]+/gi, "-")

	const accordionGroup = leftOffcanvasAccordion.appendChild(document.createElement("div"))
	accordionGroup.classList.add("accordion-item")

	const accordionItemHeader = accordionGroup.appendChild(document.createElement("h2"))
	accordionItemHeader.classList.add("accordion-header")

	const accordionItemButton = accordionItemHeader.appendChild(document.createElement("button"))
	accordionItemButton.classList.add("accordion-button")
	accordionItemButton.innerText = groupName
	accordionItemButton.setAttribute("aria-controls", collapseGroupID)
	accordionItemButton.setAttribute("aria-expanded", "true")
	accordionItemButton.setAttribute("data-bs-target", "#" + collapseGroupID)
	accordionItemButton.setAttribute("data-bs-toggle", "collapse")
	accordionItemButton.type = "button"

	const accordionItemCollapse = accordionGroup.appendChild(document.createElement("div"))
	accordionItemCollapse.classList.add("accordion-collapse", "collapse", "show")
	accordionItemCollapse.id = collapseGroupID
	accordionItemCollapse.setAttribute("data-bs-parent", "#leftOffcanvasAccordion")

	const accordionItemBody = accordionItemCollapse.appendChild(document.createElement("div"))
	accordionItemBody.classList.add("accordion-body", "iconLibAccordionBody")

	//Add Short
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "short path")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Short"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()

			placeTool.place(() => pathLineKinds.short.create([origin, origin]))
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(-1, -14, 30, 15)
		svgIcon.line(0, -7, 29, -7).stroke({ color: defaultStroke, width: 2 })
	}

	//Add Open
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "open path")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Open"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()

			placeTool.place(() => pathLineKinds.open.create([origin, origin]))
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(-1, -14, 30, 15)
		svgIcon.circle(5).fill("none").stroke({ color: defaultStroke, width: 1 }).center(4, -7)
		svgIcon.circle(5).fill("none").stroke({ color: defaultStroke, width: 1 }).center(25, -7)
	}

	//Add Text
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "text node")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Text"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()

			placeTool.place(() => rectangleKind.create(true))
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(-1, -14, 30, 15)
		svgIcon.text((add) => {
			add.tspan("Text").fill({ color: defaultStroke })
		})
	}

	//Add rectangle
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "rect rectangle node")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Rectangle/Text"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()

			placeTool.place(() => rectangleKind.create(false))
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(0, 0, 17, 12)
		svgIcon.rect(15, 10).move(1, 1).fill("none").stroke({
			color: defaultStroke,
			width: 1,
		})
	}
	//Add Ellipse
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "ellipse circle node")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Ellipse"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()
			placeTool.place(ellipseKind.create)
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(0, 0, 17, 12)
		svgIcon.ellipse(15, 10).move(1, 1).fill("none").stroke({
			color: defaultStroke,
			width: 1,
		})
	}

	//Add Polygon
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "polygon path")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Polygon"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()
			placeTool.place(polygonKind.create)
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(0, 0, 17, 12)
		svgIcon
			.polygon([
				[1, 1],
				[16, 1],
				[15, 11],
				[11, 9],
				[5, 11],
			])
			.fill("none")
			.stroke({
				color: defaultStroke,
				width: 1,
			})
	}

	//Add straight line
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "straight line path")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Straight line"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()

			placeTool.place(() => wireKind.create("none"), true)
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(0, 0, 17, 12)
		svgIcon.line(2, 10, 15, 2).stroke({ color: defaultStroke, width: 1, opacity: 1 })
	}

	//Add straight arrow
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "straight arrow path")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Straight arrow"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()

			placeTool.place(() => wireKind.create("latex"), true)
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(-1, -1, 12, 6)
		svgIcon
			.polygon([
				[6, 0],
				[10, 2],
				[6, 4],
				[6, 2.2],
				[0, 2.2],
				[0, 1.8],
				[6, 1.8],
			])
			.rotate(-30, 5, 2)
			.fill({ color: defaultStroke })
	}

	//Add arrow
	{
		const addButton: HTMLDivElement = accordionItemBody.appendChild(document.createElement("div"))
		addButton.classList.add("libComponent")
		addButton.setAttribute("searchData", "arrow path")
		addButton.ariaRoleDescription = "button"
		addButton.title = "Arrow"

		const listener = (ev: MouseEvent) => {
			ev.preventDefault()

			placeTool.place(() => wireKind.create("latex"))
		}

		addButton.addEventListener("mouseup", listener)
		addButton.addEventListener("touchstart", listener, { passive: false })

		let svgIcon = SVG.SVG().addTo(addButton)
		svgIcon.viewbox(-1, -2, 12, 8)
		svgIcon
			.polyline([
				[0, 5],
				[5, 5],
				[5, 0],
				[9.1, 0],
			])
			.stroke({ color: defaultStroke, width: 0.5 })
			.fill("none")
		svgIcon
			.polygon([
				[9, -1],
				[10.5, 0],
				[9, 1],
			])
			.fill({ color: defaultStroke })
	}
}

/** Only shows what matches the search */
function filterComponents(evt: Event) {
	evt.preventDefault()
	evt.stopPropagation()

	const element = document.getElementById("componentFilterInput") as HTMLInputElement
	const feedbacktext = document.getElementById("invalid-feedback-text")
	const filterWithRegex = document.getElementById("filterRegexButton").classList.contains("active")

	let text = element.value
	let regex = null
	if (filterWithRegex) {
		regex = new RegExp(text, "i")
		element.classList.remove("is-invalid")
		feedbacktext.classList.add("d-none")
	} else {
		try {
			regex = new RegExp(".*" + text.split("").join(".*") + ".*", "i")
			element.classList.remove("is-invalid")
			feedbacktext.classList.add("d-none")
		} catch (e) {
			text = ""
			regex = new RegExp(text, "i")
			element.classList.add("is-invalid")
			feedbacktext.classList.remove("d-none")
		}
	}

	const accordion = document.getElementById("leftOffcanvasAccordion")

	const accordionItems = accordion.getElementsByClassName("accordion-item")
	Array.prototype.forEach.call(accordionItems, (accordionItem: HTMLDivElement, index: number) => {
		const libComponents = accordionItem.getElementsByClassName("libComponent")
		let showCount = 0
		Array.prototype.forEach.call(libComponents, (libComponent: HTMLDivElement) => {
			if (text) {
				if (!(regex.test(libComponent.title) || regex.test(libComponent.getAttribute("searchData")))) {
					libComponent.classList.add("d-none")
					return
				}
			}
			libComponent.classList.remove("d-none")
			showCount++
		})
		if (showCount === 0) {
			accordionItem.classList.add("d-none")
		} else {
			accordionItem.classList.remove("d-none")
		}

		if (text) {
			accordionItem.children[0]?.children[0]?.classList.remove("collapsed")
			accordionItem.children[1]?.classList.add("show")
		} else {
			accordionItem.children[0]?.children[0]?.classList.add("collapsed")
			accordionItem.children[1]?.classList.remove("show")
		}

		if (index === 0) {
			accordionItem.children[0]?.children[0]?.classList.remove("collapsed")
			accordionItem.children[1]?.classList.add("show")
		}
	})
}
