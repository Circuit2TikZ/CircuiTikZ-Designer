import * as SVG from "@svgdotjs/svg.js"
import { type AnnotationHandle, annotationHandles } from "../../commands/annotationHandles"
import { movementOf, startTurn, type Turn } from "../../commands/turn"
import type { Component } from "../../model/component"
import type { AnyComponent } from "../../model/kinds/components"
import { add, rotated, sub, type Vector } from "../../model/values"
import { boxOf } from "../../model/geometry/points"
import type { Canvas } from "../canvas"
import { resizeHandle } from "../selectionHelper"
import type { ComponentView } from "../views/componentView"
import type { Handle } from "./dragTargets"

/** How far the handle that turns is from the edge of the component, in px at a zoom of 100 % */
const TURN_OFFSET = 35
const isForFingers = window.matchMedia("(pointer: coarse)").matches
/** At least this far from the middle and from the handles at the edge of a shape, if the offset is smaller */
const TURN_GAP = isForFingers ? 22 : 12
/** Between its middle and a label or another handle: on a label, it would be in the way when the label is dragged */
const TURN_CLEARANCE = isForFingers ? 16 : 9

/** Of its dot */
const TURN_RADIUS = 3
/** From its middle to the text with the angle. A finger covers more of it. */
const ANGLE_DISTANCE = isForFingers ? 30 : 13
const ANGLE_FONT_SIZE = 8

/** Counterclockwise, in degrees */
const angleTo = (from: Vector, to: Vector) => (Math.atan2(from.y - to.y, to.x - from.x) * 180) / Math.PI

/**
 * The handles of what is selected: one turns it. The others, only of a single component, move its label, voltage and
 * current. The ones at its points and corners belong to its view.
 */
export class SelectionHandles {
	private views: readonly ComponentView[] = []
	private frame: number | null = null
	private turnHandle: SVG.Element | null = null
	/** By the IDs of the annotation handles */
	private readonly elements = new Map<string, SVG.Element>()
	/** From the middle that it is turned around to the handle */
	private turnLine: SVG.Line | null = null
	/** While the handle that turns is dragged: where it is, and the angle to show */
	private turning: { at: Vector; middle: Vector; angle: number } | null = null
	private angleText: SVG.Text | null = null
	/**
	 * What the components were turned around last, and what they were then. The middle of their box is somewhere else
	 * after that: with a new one for each turn, they would wander and not come back.
	 */
	private pivot: { middle: Vector; components: readonly Component[] } | null = null

	constructor(private readonly canvas: Canvas) {
		const { document, selection, history } = canvas.editor
		// after the views, which listen first
		document.subscribe(() => this.update())
		selection.subscribe(() => this.update())
		history.subscribe((event) => {
			if (event !== "step") this.update()
		})
	}

	private update() {
		const { editor, views } = this.canvas
		const { selection, document } = editor
		const selected = selection.ids.filter((id) => document.has(id)).map((id) => views.get(id))
		if (selected.length !== this.views.length || selected.some((view, i) => view !== this.views[i])) {
			this.removeAll()
			this.views = selected
		}
		if (selected.length === 1) {
			this.updateTurnHandle()
			this.updateAnnotations(selected[0])
		} else if (selected.length > 1) {
			// all have to be measured: once for each picture, not for each step of a drag
			this.frame ??= requestAnimationFrame(() => {
				this.frame = null
				if (this.views.length > 1) this.updateTurnHandle()
			})
		}
	}

	private removeAll() {
		const elements = [...this.elements.values(), ...(this.turnHandle ? [this.turnHandle] : [])]
		if (this.frame !== null) cancelAnimationFrame(this.frame)
		this.frame = null
		// first, the end of a drag can ask for an update
		this.elements.clear()
		this.turnHandle = null
		this.turnLine?.remove()
		this.turnLine = null
		this.endTurning()
		this.pivot = null
		elements.forEach((element) => this.remove(element))
	}

	private remove(element: SVG.Element) {
		this.canvas.targets.remove(element)
		element.remove()
	}

	private get ids() {
		return this.views.map(({ data }) => data.id)
	}

	/** @param drag returns what a step of the drag does */
	private add(element: SVG.Element, name: string, drag: (mouse: Vector) => Handle["dragMove"]) {
		const [component] = this.views
		const ids = this.ids
		const { document } = this.canvas.editor
		const state = () => JSON.stringify(ids.map((id) => document.get(id)))
		let before: string
		let move: Handle["dragMove"]
		element.node.dataset.handle = name
		this.canvas.targets.add({
			element,
			component,
			handle: {
				isFree: true,
				dragStart: (mouse) => {
					before = state()
					move = drag(mouse)
				},
				dragMove: (mouse, event) => move(mouse, event),
				dragEnd: () => {
					const middle = this.turning?.middle
					this.endTurning()
					if (!ids.every((id) => document.has(id))) return false
					if (middle) this.pivot = { middle, components: ids.map((id) => document.get(id)) }
					this.update()
					return state() !== before
				},
			},
		})
	}

	//---------------------------------------------------- turning -----------------------------------------------------

	private updateTurnHandle() {
		if (this.turning) {
			this.placeTurnHandle(this.turning.at, this.turning.middle)
			return
		}
		const turn = startTurn(this.canvas.editor, this.ids, this.middleOfLastTurn())
		if (!turn) return
		if (!this.turnHandle) {
			this.turnLine = this.canvas.marks.line(0, 0, 0, 0).stroke({ color: "var(--canvas-handle)", width: 0.5 })
			this.turnLine.addClass("pointerNone")
			this.turnHandle = createTurnHandle(this.canvas.marks)
			this.add(this.turnHandle, "turn", (mouse) => this.startTurning(mouse))
		}
		this.placeTurnHandle(this.placeOfTurnHandle(turn), turn.middle)
	}

	/** It moves with the components. Null if they weren't turned, or were changed after that. */
	private middleOfLastTurn(): Vector | null {
		if (!this.pivot) return null
		const { document } = this.canvas.editor
		const components = this.ids.map((id) => document.get(id))
		const movement = movementOf(this.pivot.components, components)
		this.pivot = movement && { middle: add(this.pivot.middle, movement), components }
		return this.pivot?.middle ?? null
	}

	private placeOfTurnHandle(turn: Turn): Vector {
		const annotations = this.views.length === 1 ? this.handlesOf(this.views[0]) : []
		return placeOfTurnHandle(
			this.views,
			turn,
			annotations.map(({ points }) => points)
		)
	}

	private placeTurnHandle(at: Vector, middle: Vector) {
		const angle = angleTo(middle, at)
		this.turnHandle?.attr("transform", `translate(${at.x} ${at.y}) rotate(${90 - angle})`)
		const end = rotated({ x: at.x, y: at.y + TURN_RADIUS }, angle - 90, at)
		this.turnLine?.plot(middle.x, middle.y, end.x, end.y)
	}

	/** Beside the handle, on the side that is away from the components */
	private showAngle({ at, middle, angle }: { at: Vector; middle: Vector; angle: number }) {
		if (!this.angleText) {
			this.angleText = this.canvas.marks.text("").addClass("turnAngle").addClass("pointerNone")
			this.angleText.attr({ "font-size": ANGLE_FONT_SIZE, "text-anchor": "middle" })
		}
		// -180° is shown like 180°, and never as -0
		const degrees = Number(angle.toFixed(1)) || 0
		const text = `${degrees === -180 ? 180 : degrees}°`
		const direction = (angleTo(middle, at) * Math.PI) / 180
		const [x, y] = [Math.cos(direction), -Math.sin(direction)]
		// the text is wider than high
		const distance = ANGLE_DISTANCE + Math.abs(x) * text.length * ANGLE_FONT_SIZE * 0.25
		this.angleText.node.textContent = text
		this.angleText.attr({ x: at.x + x * distance, y: at.y + y * distance + ANGLE_FONT_SIZE * 0.35 })
	}

	private endTurning() {
		this.turning = null
		this.angleText?.remove()
		this.angleText = null
	}

	private startTurning(start: Vector): Handle["dragMove"] {
		const turn = startTurn(this.canvas.editor, this.ids, this.middleOfLastTurn())
		const { middle } = turn
		const radius = new SVG.Point(sub(start, middle)).abs()
		return (mouse, event) => {
			const angle = angleTo(middle, mouse)
			const at = rotated({ x: middle.x + radius, y: middle.y }, angle, middle)
			this.turning = { at, middle, angle: turn.angle }
			this.turning.angle = turn.to(turn.angle + angle - angleTo(middle, start), event.shiftKey)
			// also if the angle is still the same step
			this.placeTurnHandle(at, middle)
			this.showAngle(this.turning)
		}
	}

	//-------------------------------------------------- annotations ---------------------------------------------------

	private updateAnnotations(view: ComponentView) {
		const handles = this.handlesOf(view)
		const ids = new Set(handles.map(({ id }) => id))
		for (const [id, element] of [...this.elements]) {
			if (ids.has(id)) continue
			this.elements.delete(id)
			this.remove(element)
		}
		for (const { id, points } of handles) {
			if (!this.elements.has(id)) {
				const element = points.length > 1 ? createFrame(this.canvas.marks) : resizeHandle(this.canvas.marks)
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

/**
 * Above the component and turned with it. Labels and leads don't count, but it isn't on one of the obstacles. A path is
 * never upside down.
 *
 * @param obstacles the points around each one
 */
function placeOfTurnHandle(
	views: readonly ComponentView[],
	{ middle, angle }: Turn,
	obstacles: readonly (readonly Vector[])[]
): Vector {
	const data = views.length === 1 ? (views[0].data as AnyComponent) : null
	const isUpsideDown = data?.kind === "path" && Math.abs(angle) > 90
	const up = rotated({ x: 0, y: -1 }, isUpsideDown ? angle - 180 : angle)
	// how far each corner is above the middle
	const heights = views.flatMap(({ corners }) =>
		corners.map(({ x, y }) => (x - middle.x) * up.x + (y - middle.y) * up.y)
	)
	const [top, bottom] = [Math.max(...heights), Math.min(...heights)]
	// half of the height, or more for a symbol whose origin is at its lower side
	const edge = Math.max(top, (top - bottom) / 2)
	const hasHandles = data !== null && ("size" in data || data.kind === "wire" || data.kind === "polygon")
	const boxes = obstacles.map(boxOf)
	const isCovering = ({ x, y }: Vector) =>
		boxes.some(
			({ min, max }) =>
				x > min.x - TURN_CLEARANCE &&
				x < max.x + TURN_CLEARANCE &&
				y > min.y - TURN_CLEARANCE &&
				y < max.y + TURN_CLEARANCE
		)
	const at = (distance: number) => ({ x: middle.x + up.x * distance, y: middle.y + up.y * distance })
	let distance = Math.max(edge + TURN_OFFSET, TURN_GAP + (hasHandles ? edge : 0))
	// it ends: it leaves every box at some point
	while (isCovering(at(distance))) distance += 1
	return at(distance)
}

/** Around 0, with the middle that it turns around below: a dot with an arrow to each side */
function createTurnHandle(layer: SVG.G): SVG.Element {
	const handle = layer.group()
	handle.circle(14).center(0, 0).fill("transparent").stroke("none").addClass("handleArea")
	handle
		.circle(2 * TURN_RADIUS)
		.center(0, 0)
		.fill("var(--canvas-handle)")
		.stroke("none")
	for (const side of [-1, 1]) {
		handle
			.path(`M ${side * 5} 0.5 Q ${side * 8.5} 1.2 ${side * 11} 4 m ${side * -3} -0.3 l ${side * 3} 0.3 l 0 -3`)
			.fill("none")
			.stroke({ color: "var(--canvas-handle)", width: 1, linecap: "round", linejoin: "round" })
	}
	handle.node.style.cursor = "grab"
	return handle
}

/** Around a text */
const createFrame = (layer: SVG.G): SVG.Polygon =>
	layer.polygon().fill("transparent").stroke({ color: "var(--canvas-handle)", width: 0.5, dasharray: "2, 1.5" })
