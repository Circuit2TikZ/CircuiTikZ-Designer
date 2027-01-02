import * as SVG from "@svgdotjs/svg.js"
import type { Component } from "../../model/component"
import type { Canvas } from "../canvas"
import type { Vector } from "../../model/values"
import {
	cornersOf,
	hoverColor,
	rectRectIntersection,
	referenceColor,
	selectedBoxWidth,
	selectionColor,
} from "../selectionHelper"
import type { SnapPoint, SnappingInfo } from "../snapping/snapPoint"

/**
 * A component on the canvas: its elements, and how it is placed and dragged. Everything else is in `model/`. It shows its
 * data and changes it in the document, which then calls `show`.
 */
export abstract class ComponentView<C extends Component = Component> {
	/** What is shown. It belongs to the document, or to the place tool until it is placed. Is replaced, never changed. */
	public data: C
	/** Whether the cursor shows where the next point goes while it is placed */
	public readonly isPlacedByPoints: boolean = false

	/**
	 * the position of the component reference point in world coordinates
	 */
	public position: SVG.Point

	/** The group that it is in, if there is one */
	public get parentGroup(): ComponentView | null {
		const { editor, views } = this.canvas
		const { id } = this.data
		return editor.document.has(id) ? views.get(editor.document.parentOf(id)) : null
	}

	public get isSelected(): boolean {
		return this.canvas.editor.selection.has(this.data.id)
	}

	/** Null if it has to be measured when it is needed next */
	protected _bbox: SVG.Box | null = null
	/**
	 * The box around the component in world coordinates. Kinds that can't calculate it measure it here and not while they
	 * are drawn: the browser would lay out the whole page again for each of many new components.
	 */
	public get bbox(): SVG.Box {
		return (this._bbox ??= this.visualization.bbox())
	}

	/** The corners of the component itself, turned like it: without labels and the leads of a path */
	public get corners(): Vector[] {
		return cornersOf(this.bbox)
	}

	/**
	 * the SVG.js Element which represents the visualization/graphics of the component on the canvas. This includes the actual component as well the label, the element used for dragging and other parts. Should probably always be a group containing more svg components
	 */
	public visualization: SVG.Element

	/**
	 * The SVG.js Element which is used to visualize the selection of the component. Should probably always be a rectangle
	 */
	public selectionElement: SVG.Element = null

	/**
	 * The SVG.js Element which is used to visualize the component. This has to be added to the visualization element as a child @see ComponentView.visualization
	 */
	public componentVisualization: SVG.Element

	/**
	 * the element which can be grabbed and dragged. Mostly the whole visualization, but for some components it might be a sub-element
	 */
	protected dragElement: SVG.Element

	/**
	 * A List of all the Snapping points of this component
	 */
	public snappingPoints: SnapPoint[]

	private _isHovered = false

	public get isHovered(): boolean {
		return this._isHovered
	}

	public set isHovered(value: boolean) {
		this._isHovered = value
		this.showSeletedOrHovered()
	}

	constructor(
		protected readonly canvas: Canvas,
		data: C
	) {
		this.data = data
		this.position = new SVG.Point()
		this.selectionElement = canvas.marks.rect(0, 0).hide()
		this.selectionElement.node.classList.add("selectionElement")
		this.visualization = canvas.components.group()
		this.dragElement = this.visualization
	}

	/**
	 * Used by the snap controller to figure out which of the snapping points should be taken into account for snapping and if their should be additional snapping points, which are not normally part of the component (for example the center point of a node component, which should be snappable when moving this component but not snappable when being snapped to this component)
	 */
	public abstract getSnappingInfo(): SnappingInfo

	/** The layer for its snap points */
	public get marks(): SVG.G {
		return this.canvas.marks
	}

	/** The select tool can move it from now on */
	public makeDraggable(): void {
		this.visualization.node.classList.add("draggable")
		this.canvas.targets.add({ element: this.dragElement, component: this })
	}

	protected abstract recalculateResizePoints(): void

	/** Draws the data. Called for each step of a drag, so it keeps what is the same. */
	protected abstract redraw(): void

	/**
	 * update the graphics corresponding to the component selection visualization
	 */
	protected recalculateSelectionVisuals(): void {
		if (this.selectionElement) {
			let box = this.visualization.bbox().transform(this.getTransformMatrix())

			this.selectionElement.size(box.w, box.h)
			this.selectionElement.center(box.cx, box.cy)
		}
	}

	private get isSelectionReference(): boolean {
		return this.canvas.editor.selection.reference === this.data.id
	}

	private viewAsSelected = false
	/**
	 * Show or hide the selection visualization of the component. This has to be distinct from the actual selection state due to how the selection controller works
	 * @param show if the component should appear selected or not
	 */
	public viewSelected(show: boolean): void {
		this.viewAsSelected = show
		this.showSeletedOrHovered()
	}

	private showSeletedOrHovered() {
		if (this.viewAsSelected || this.isHovered) {
			this.canvas.marks.put(this.selectionElement)
			this.selectionElement.show()
			// It is drawn above the handles and must not take their mouse events. Set here, since subclasses replace it.
			this.selectionElement.node.style.pointerEvents = "none"

			const color =
				this.isHovered ? hoverColor
				: this.isSelectionReference ? referenceColor
				: selectionColor

			this.selectionElement
				.stroke({
					width: selectedBoxWidth,
					color: color,
					dasharray: this.isSelectionReference ? "1, 1" : "4, 2",
				})
				.fill("none")
			this.recalculateSelectionVisuals()
		} else {
			this.selectionElement.hide()
		}
	}

	/**
	 * Checks if the component is inside the selection visualization. The default implementation is a rect-rect intersection check between the selection rectangle and the component bounding box. Override this for a more sophisticated check
	 * @param selectionRectangle where the current selection is requested
	 * @returns true if the selection rectangle encompases (a part of) the component
	 */
	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		return rectRectIntersection(this.bbox, selectionRectangle)
	}

	/**
	 * convert this component to be used with the svg export, i.e. clones the visualization and handles all use elements. override this to add custom functionality like removing additional elements.
	 * @param defs which definitions this component uses should be added to the map<id, element>. defs should be checked before adding to avoid duplicates
	 */
	public toSVG(defs: Map<string, SVG.Element>): SVG.Element {
		// with the ids, since clipping paths are referenced by them
		const copiedSVG = this.visualization.clone(true, false)
		for (const use of copiedSVG.find("use")) {
			let id = use.node.getAttribute("xlink:href") ?? use.node.getAttribute("href")
			if (id) {
				id = id.startsWith("#") ? id.slice(1) : id
				if (!defs.has(id)) {
					const element = new SVG.Element(document.getElementById(id).cloneNode(true))
					defs.set(id, element)
				}
			}
		}
		// the glyphs of formulas are in `defs` now
		copiedSVG.find("defs.glyphs").forEach((glyphs) => glyphs.remove())
		return copiedSVG
	}
	/** Changes the document, which then calls `show`. Until the component is placed, it is only changed here. */
	protected change(values: Partial<C>) {
		const { document } = this.canvas.editor
		if (document.has(this.data.id)) {
			document.update(this.data.id, values)
		} else {
			this.show({ ...this.data, ...values })
		}
	}

	/** Shows the new data of the component, after the document changed */
	public show(data: C): void {
		this.data = data
		this.redraw()
	}

	/** Shows the first data of a new view, see createView.ts. The component is already placed. */
	public load(data: C): void {
		this.finishedPlacing = true
		this.makeDraggable()
		this.show(data)
	}

	/**
	 * Obtain the transformation matrix which transforms an object from the local coordinates to the world coordiantes.
	 * Default implementation returns the identity matrix, i.e. local coordinates = world coordinates.
	 *
	 * Override this!
	 *
	 * @returns the transformation matrix
	 */
	public getTransformMatrix(): SVG.Matrix {
		return new SVG.Matrix()
	}

	/**
	 * Update the position of all snapping points associated with this component.
	 * @param matrix which matrix to use. probably the one returned by {@link getTransformMatrix}
	 */
	public recalculateSnappingPoints(matrix?: SVG.Matrix) {
		for (const snappingPoint of this.snappingPoints) {
			snappingPoint.recalculate(matrix)
		}
	}

	/**
	 * remove the component from the canvas
	 */
	public remove(): void {
		this.canvas.targets.remove(this.dragElement)
		this.canvas.editor.layouts.forget(this.data.id)
		this.visualization.remove()
		this.viewSelected(false)
		this.selectionElement?.remove()
	}

	// component placement code
	/**
	 * if the component is finished placing down/creating
	 */
	protected finishedPlacing = false
	public get isPlaced(): boolean {
		return this.finishedPlacing
	}

	/**
	 * Override this if the component can be rotated while placing down.
	 * @param angleDeg how far to rotate
	 */
	public placeRotate(angleDeg: number): void {}

	/**
	 * Override this if the component can be flipped while placing down.
	 * @param horizontal on which axis to rotate
	 */
	public placeFlip(horizontal: boolean): void {}

	/**
	 *
	 * @param pos where the mouse/pointer/cursor was moved
	 * @param ev the context of the movement
	 */
	public abstract placeMove(pos: SVG.Point, ev?: Event): void
	/**
	 * One placement step. Probably a click or touch. Return true if the component is done with the placement.
	 * @param pos where the mouse/pointer/cursor is
	 * @param ev the context of the click/touch
	 * @returns true if the placing is done, false otherwise
	 */
	public abstract placeStep(pos: SVG.Point, ev?: Event): boolean
	/**
	 * Called by the place tool after {@link placeStep}==true to clean up the component placement. Also instantly finishes the placement when called
	 */
	public abstract placeFinish(): void // call this to force the placement to finish
}
