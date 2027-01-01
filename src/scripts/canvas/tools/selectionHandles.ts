import * as SVG from "@svgdotjs/svg.js"
import { type AnnotationHandle, annotationHandles } from "../../commands/annotationHandles"
import { startTurn, type Turn } from "../../commands/turn"
import type { AnyComponent } from "../../model/kinds/components"
import { rotated, sub, type Vector } from "../../model/values"
import type { Canvas } from "../canvas"
import { resizeHandle } from "../selectionHelper"
import type { ComponentView } from "../views/componentView"
import type { Handle } from "./dragTargets"

/** From the component to the handle that turns it. For fingers, its larger area must not cover the handles of a box. */
const TURN_DISTANCE = window.matchMedia("(pointer: coarse)").matches ? 22 : 12

/** Counterclockwise, in degrees */
const angleTo = (from: Vector, to: Vector) => (Math.atan2(from.y - to.y, to.x - from.x) * 180) / Math.PI

/**
 * The handles of a component that is selected alone: one turns it, the others move its label, voltage and current. The
 * ones at its points and corners belong to its view.
 */
export class SelectionHandles {
	private view: ComponentView | null = null
	private turnHandle: SVG.Element | null = null
	/** By the IDs of the annotation handles */
	private readonly elements = new Map<string, SVG.Element>()
	private annotationsShown = false
	/** Where the handle that turns is while it is dragged, otherwise null */
	private turnedTo: Vector | null = null

	constructor(private readonly canvas: Canvas) {
		const { document, selection, history } = canvas.editor
		// after the views, which listen first
		document.subscribe(() => this.update())
		selection.subscribe(() => this.update())
		history.subscribe((event) => {
			if (event !== "step") this.update()
		})
	}

	/** Only while the panel shows them, so that the canvas isn't crowded */
	public showAnnotations(show: boolean) {
		this.annotationsShown = show
		this.update()
	}

	private update() {
		const { editor, views } = this.canvas
		const { selection, document } = editor
		const [id] = selection.ids
		const isSingle = selection.size === 1 && document.has(id)
		const view = isSingle ? views.get(id) : null
		if (view !== this.view) {
			this.removeAll()
			this.view = view
		}
		if (view) {
			this.updateTurnHandle(view)
			this.updateAnnotations(view)
		}
	}

	private removeAll() {
		const elements = [...this.elements.values(), ...(this.turnHandle ? [this.turnHandle] : [])]
		// first, the end of a drag can ask for an update
		this.elements.clear()
		this.turnHandle = null
		this.turnedTo = null
		elements.forEach((element) => this.remove(element))
	}

	private remove(element: SVG.Element) {
		this.canvas.targets.remove(element)
		element.remove()
	}

	/** @param drag returns what a step of the drag does */
	private add(element: SVG.Element, name: string, drag: (mouse: Vector) => Handle["dragMove"]) {
		const view = this.view
		const { document } = this.canvas.editor
		const state = () => JSON.stringify(document.get(view.data.id))
		let before: string
		let move: Handle["dragMove"]
		element.node.dataset.handle = name
		this.canvas.targets.add({
			element,
			component: view,
			handle: {
				isFree: true,
				dragStart: (mouse) => {
					before = state()
					move = drag(mouse)
				},
				dragMove: (mouse, event) => move(mouse, event),
				dragEnd: () => {
					this.turnedTo = null
					if (!document.has(view.data.id)) return false
					this.update()
					return state() !== before
				},
			},
		})
	}

	//---------------------------------------------------- turning -----------------------------------------------------

	private updateTurnHandle(view: ComponentView) {
		const turn = startTurn(this.canvas.editor, view.data.id)
		if (!turn) return
		if (!this.turnHandle) {
			this.turnHandle = createTurnHandle(this.canvas.svg)
			this.add(this.turnHandle, "turn", (mouse) => this.startTurning(view, mouse))
		}
		const { x, y } = this.turnedTo ?? placeOfTurnHandle(view, turn)
		this.turnHandle.center(x, y)
	}

	private startTurning(view: ComponentView, start: Vector): Handle["dragMove"] {
		const turn = startTurn(this.canvas.editor, view.data.id)
		const { middle } = turn
		const radius = new SVG.Point(sub(start, middle)).abs()
		return (mouse, event) => {
			const angle = angleTo(middle, mouse)
			this.turnedTo = rotated({ x: middle.x + radius, y: middle.y }, angle, middle)
			turn.to(turn.angle + angle - angleTo(middle, start), event.shiftKey)
			// also if the angle is still the same step
			this.turnHandle?.center(this.turnedTo.x, this.turnedTo.y)
		}
	}

	//-------------------------------------------------- annotations ---------------------------------------------------

	private updateAnnotations(view: ComponentView) {
		const handles = this.annotationsShown ? this.handlesOf(view) : []
		const ids = new Set(handles.map(({ id }) => id))
		for (const [id, element] of [...this.elements]) {
			if (ids.has(id)) continue
			this.elements.delete(id)
			this.remove(element)
		}
		for (const { id, points } of handles) {
			if (!this.elements.has(id)) {
				const element = points.length > 1 ? createFrame(this.canvas.svg) : resizeHandle(this.canvas.svg)
				element.node.style.cursor = "move"
				this.elements.set(id, element)
				this.add(element, id, (mouse) => this.startMoving(view, id, mouse))
			}
			const element = this.elements.get(id)
			if (element instanceof SVG.Polygon) element.plot(points.flatMap(({ x, y }) => [x, y]))
			else element.center(points[0].x, points[0].y)
		}
	}

	private handlesOf = (view: ComponentView): AnnotationHandle[] =>
		annotationHandles(this.canvas.editor, view.data as AnyComponent)

	private startMoving(view: ComponentView, id: string, start: Vector): Handle["dragMove"] {
		const handle = this.handlesOf(view).find((each) => each.id === id)
		return (mouse, event) =>
			this.canvas.editor.document.update(view.data.id, handle.moved(sub(mouse, start), event.shiftKey))
	}
}

/** Above the component with its labels, and turned with it. A path is never upside down. */
function placeOfTurnHandle({ bbox, visualization, data }: ComponentView, { middle, angle }: Turn): Vector {
	const box = bbox.merge(visualization.bbox())
	const isUpsideDown = (data as AnyComponent).kind === "path" && Math.abs(angle) > 90
	const up = rotated({ x: 0, y: -1 }, isUpsideDown ? angle - 180 : angle)
	const toBorder = (direction: number, before: number, behind: number) =>
		Math.abs(direction) < 1e-6 ? Infinity : (direction > 0 ? behind : before) / Math.abs(direction)
	const distance =
		TURN_DISTANCE +
		Math.min(
			toBorder(up.x, middle.x - box.x, box.x2 - middle.x),
			toBorder(up.y, middle.y - box.y, box.y2 - middle.y)
		)
	return { x: middle.x + up.x * distance, y: middle.y + up.y * distance }
}

/** Round, the ones that set a point are squares */
function createTurnHandle(svg: SVG.Svg): SVG.Element {
	const handle = svg.group()
	handle.circle(14).fill("transparent").stroke("none").addClass("handleArea")
	handle.circle(6).fill("var(--canvas-handle)").stroke("none").move(4, 4)
	handle.node.style.cursor = "grab"
	return handle
}

/** Around a text */
const createFrame = (svg: SVG.Svg): SVG.Polygon =>
	svg.polygon().fill("transparent").stroke({ color: "var(--canvas-handle)", width: 0.5, dasharray: "2, 1.5" })
