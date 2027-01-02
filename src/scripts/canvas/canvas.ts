import { keepLinksInApp } from "./cleanFormula"
import * as SVG from "@svgdotjs/svg.js"
import "@svgdotjs/svg.panzoom.js"
import "./svgExtensions"
import type { CanvasAccess, CanvasPosition } from "../commands/app"
import type { Editor } from "../editor/editor"
import type { Box } from "../model/measure"
import type { ComponentId } from "../model/component"
import type { ViewSettings, ViewValues } from "../state/viewSettings"
import { isTouch } from "./keys"
import { PinHighlight } from "./pinHighlight"
import { SnapCursor } from "./snapping/snapCursor"
import { Snapping } from "./snapping/snapping"
import { DragTargets } from "./tools/dragTargets"
import { SelectionHandles } from "./tools/selectionHandles"
import { ComponentViews } from "./views/componentViews"

type PanningEventDetail = {
	box: SVG.Box
	event: MouseEvent
}

type WheelZoomEventDetail = {
	level: number
	focus: SVG.Point
}

type PinchZoomEventDetail = {
	box: SVG.Box
	focus: SVG.Point
}

const ZOOM_MIN = 0.25
const ZOOM_MAX = 10

/** The drawing area: shows the components of an editor, the grid and the axes, and knows which part is visible */
export class Canvas implements CanvasAccess {
	/** The root, with the grid and the two layers */
	public readonly svg: SVG.Svg
	/** The layer of the components, in drawing order */
	public readonly components: SVG.G
	/** The layer above it, for everything that isn't part of the circuit: handles, selection, snap points, cursor */
	public readonly marks: SVG.G
	private readonly paper = SVG.SVG("#grid") as SVG.Rect
	private readonly xAxis = SVG.SVG("#xAxis") as SVG.Line
	private readonly yAxis = SVG.SVG("#yAxis") as SVG.Line

	public readonly views: ComponentViews
	public readonly targets = new DragTargets()
	public readonly snapping: Snapping
	public readonly cursor: SnapCursor
	private readonly handles: SelectionHandles
	private readonly pinHighlight: PinHighlight

	/**
	 * Needed for window size changes to reconstruct the old zoom level.
	 */
	private canvasBounds: DOMRect | null = null
	/** From the screen to the canvas. Null if something moved since it was calculated. */
	private invScreenCTM: SVG.Matrix | null = null

	private zoomCurrent = 2
	public get zoom() {
		return this.zoomCurrent
	}

	/** Where the mouse was last */
	public lastPoint = new SVG.Point(0, 0)

	constructor(
		element: SVGSVGElement,
		public readonly editor: Editor,
		public readonly settings: ViewSettings
	) {
		localStorage.removeItem("circuitikz-designer-view")
		this.svg = new SVG.Svg(element)
		this.components = this.svg.group().id("components")
		this.marks = this.svg.group().id("marks")
		this.views = new ComponentViews(this)
		this.snapping = new Snapping(this)
		this.cursor = new SnapCursor(this.marks)

		// The canvas handlers call preventDefault() on mousedown/touchstart, which also keeps the focus in a
		// previously used input field, where all keyboard shortcuts are ignored, or a button. So release the focus manually.
		// Capture phase: runs before any other handler, so the field's focusout still sees the old selection.
		this.svg.node.addEventListener(
			"pointerdown",
			() => {
				const focused = document.activeElement
				if (focused instanceof HTMLElement && focused != document.body) {
					focused.blur()
				}
			},
			{ capture: true }
		)

		keepLinksInApp(this.svg.node)

		this.onResizeCanvas()
		this.resetView()

		// observe page size change
		new ResizeObserver(this.onResizeCanvas.bind(this)).observe(this.svg.node)

		// init pan & zoom
		this.setPanning(true)

		// Drag picture with mouse
		this.svg.on("panning", this.movePaper, this, { passive: false })

		// Mouse wheel OR pinch zoom
		// Wheel zoom is fired before the actual change and has no detail.box and is thus ignored. It will be handled by wheel.panZoom.
		this.svg.on("zoom", this.movePaper, this, { passive: true })

		for (const type of ["mousemove", "touchmove"]) {
			this.svg.on(type, (event: Event) => {
				this.lastPoint = this.pointOf(event as MouseEvent | TouchEvent)
			})
		}

		for (const name of ["viewbox", "zoom"] as const) {
			const original = this.svg[name] as (...args: unknown[]) => unknown
			;(this.svg as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
				this.invScreenCTM = null
				return original.apply(this.svg, args)
			}
		}

		settings.subscribe((values) => this.showGrid(values))

		const { selection, history } = editor
		selection.subscribe(() => this.views.showSelection())
		history.subscribe((event) => {
			if (event !== "step") this.views.showSelection()
		})
		this.handles = new SelectionHandles(this)
		this.pinHighlight = new PinHighlight(this)
	}

	public showPin(pin: string | null) {
		this.pinHighlight.show(pin)
	}

	public get position(): CanvasPosition {
		const { x, y, width, height } = this.svg.viewbox()
		return { viewBox: { x, y, width, height }, viewZoom: this.zoomCurrent }
	}
	public set position({ viewBox, viewZoom }: CanvasPosition) {
		this.svg.viewbox(new SVG.Box(viewBox.x, viewBox.y, viewBox.width, viewBox.height))
		this.svg.zoom(viewZoom, new SVG.Point())
		this.zoomCurrent = viewZoom
		this.onResizeCanvas()
	}

	public moveBy(x: number, y: number) {
		const box = this.svg.viewbox()
		this.svg.viewbox(box.x + x, box.y + y, box.w, box.h)
		this.movePaper({ detail: {} } as CustomEvent)
	}

	public get parts() {
		return this.views.all
	}

	public boundsOf(id: ComponentId): Box {
		const { x, y, x2, y2 } = this.views.get(id).bbox
		return { min: { x, y }, max: { x: x2, y: y2 } }
	}

	public resetView() {
		// shift whole canvas down such that the origin is in the bottom left corner
		let box = this.svg.viewbox()
		box.x = 0
		box.y = 0

		box.y -= box.h
		// shift canvas up right to see the axes with the default view
		let moveAmount = Math.max(0.05 * Math.min(box.w, box.h), 10)
		box.x -= moveAmount
		box.y += moveAmount
		this.svg.viewbox(box)
		this.zoomCurrent = 2
		this.svg.zoom(this.zoomCurrent, new SVG.Point())
		this.onResizeCanvas()
	}

	public fitView() {
		let bbox: SVG.Box = null
		for (const component of this.views.all) {
			let compBBox = component.visualization.bbox()
			if (bbox) {
				bbox = bbox.merge(compBBox)
			} else {
				bbox = compBBox
			}
		}

		if (bbox) {
			let canvasBox = this.svg.viewbox()
			// the toolbar covers the upper edge
			const { clientHeight } = this.svg.node
			const covered = document.getElementById("toolbar").offsetHeight / clientHeight
			let zoomFactor = Math.min(canvasBox.w / bbox.w, (canvasBox.h * (1 - covered)) / bbox.h) * 0.98 // sligtly more zoomed out
			if (zoomFactor * this.zoomCurrent > ZOOM_MAX) {
				zoomFactor = ZOOM_MAX / this.zoomCurrent
			} else if (zoomFactor * this.zoomCurrent < ZOOM_MIN) {
				zoomFactor = ZOOM_MIN / this.zoomCurrent
			}
			let newSize = new SVG.Point(canvasBox.w, canvasBox.h).mul(zoomFactor)
			canvasBox = new SVG.Box(bbox.cx - newSize.x / 2, bbox.cy - newSize.y / 2, newSize.x, newSize.y)
			this.svg.viewbox(canvasBox)
			this.zoomCurrent *= zoomFactor
			this.svg.zoom(this.zoomCurrent, new SVG.Point(bbox.cx, bbox.cy))
			const { x, y, w, h } = this.svg.viewbox()
			this.svg.viewbox(x, y - (h * covered) / 2, w, h)
			this.onResizeCanvas()
		} else {
			this.resetView()
		}
	}

	private canPan: boolean
	/** Whether the right mouse button moves the canvas. Two fingers and the mouse wheel always do. */
	public setPanning(enabled: boolean) {
		if (enabled === this.canPan) return
		this.canPan = enabled
		// this listener must be inserted after the normal panZoom listeners --> unregister first
		this.svg.off("wheel.panZoom", this.movePaper)
		this.svg.panZoom({
			panning: enabled,
			pinchZoom: true,
			wheelZoom: true,
			panButton: enabled ? 2 : 99,
			oneFingerPan: false,
			zoomFactor: 0.1,
			zoomMin: ZOOM_MIN,
			zoomMax: ZOOM_MAX,
		})

		// Listens for same event as svg.panzoom.js, but is added thereafter. Thus this gets called after panzoom is
		// done moving the picture.
		// @param {WheelEvent} evt
		this.svg.on("wheel.panZoom", this.movePaper, this, { passive: true })
	}

	/** Where the mouse or the first finger is on the canvas */
	public pointOf(event: MouseEvent | TouchEvent): SVG.Point {
		// after a touch, the finger is only in `changedTouches`
		const { clientX, clientY } = isTouch(event) ? (event.touches[0] ?? event.changedTouches[0]) : event
		this.invScreenCTM ??= this.svg.screenCTM().inverseO()
		return new SVG.Point(clientX, clientY).transformO(this.invScreenCTM)
	}

	private showGrid({ gridVisible, majorGridSizecm, majorGridSubdivisions }: ViewValues) {
		this.paper.node.toggleAttribute("hidden", !gridVisible)

		const inUnits = (distance: number) => {
			const length = new SVG.Number(distance, "cm")
			return [length.toString(), length.convertToUnit("px").value] as const
		}
		const [minor, minorPx] = inUnits(majorGridSizecm / majorGridSubdivisions)
		const [major, majorPx] = inUnits(majorGridSizecm)

		const minorGrid = document.getElementById("smallGridPattern")
		minorGrid.setAttribute("width", minor)
		minorGrid.setAttribute("height", minor)
		minorGrid.children[0].setAttribute("d", `M ${minorPx} 0 L 0 0 0 ${minorPx}`)

		const majorGrid = document.getElementById("gridPattern")
		const [background, lines] = majorGrid.children
		for (const element of [majorGrid, background]) {
			element.setAttribute("width", major)
			element.setAttribute("height", major)
		}
		lines.setAttribute("d", `M ${majorPx} 0 L 0 0 0 ${majorPx}`)
	}

	/**
	 * Called if the window/page is resized.
	 *
	 * Corrects the canvas viewBox. Also calls `#movePaper` to fix the axis.
	 */
	private onResizeCanvas() {
		const newCanvasBounds = this.svg.node.getBoundingClientRect()
		/** @type {SVG.Box} */
		const oldViewbox: SVG.Box = this.svg.viewbox() || new SVG.Box()
		const zoom =
			!this.canvasBounds ? 1 : (
				Math.max(
					0.25,
					Math.min(
						10,
						this.canvasBounds.width / oldViewbox.width,
						this.canvasBounds.height / oldViewbox.height
					)
				)
			)

		const newViewbox = new SVG.Box(
			oldViewbox.x,
			oldViewbox.y,
			newCanvasBounds.width / zoom,
			newCanvasBounds.height / zoom
		)
		this.svg.viewbox(newViewbox)

		let customEvent = new CustomEvent<PanningEventDetail>("", {
			detail: {
				box: newViewbox,
				event: null,
			},
		})
		this.movePaper(customEvent) // fixes axis

		this.canvasBounds = newCanvasBounds
	}

	/**
	 * Move paper/grid and axis on zoom/pan.
	 */
	private movePaper(
		evt: CustomEvent<PanningEventDetail> | CustomEvent<WheelZoomEventDetail> | CustomEvent<PinchZoomEventDetail>
	) {
		if (evt.detail instanceof Object && "level" in evt.detail) {
			this.zoomCurrent = evt.detail.level
		}
		let box: SVG.Box = this.svg.viewbox()
		this.paper.move(box.x, box.y)
		this.xAxis.attr({ x1: box.x, x2: box.x2 })
		this.yAxis.attr({ y1: box.y, y2: box.y2 })
	}
}
