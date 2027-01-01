import * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	CircuitComponent,
	type ComponentSaveObject,
	ComponentSymbol,
	defaultStroke,
	LineBipoleComponent,
	MainController,
	setColorVariable,
	SnapPoint,
} from "../internal"
import type { Annotation } from "../ctikz/annotations"
import { PX } from "../ctikz/svg"
import type { SavedFields } from "../model/feature"
import { lineWidthOf } from "../model/features/lineWidth"
import { middleOf } from "../model/geometry/twoPoints"
import { type PathSymbol, pathSymbolKind, type PathSymbolKind, type PathSymbolLayout } from "../model/kinds/pathSymbol"
import { lineRectIntersection, pointInsideRect, selectedBoxWidth, selectionSize } from "../utils/selectionHelper"
import {
	createDrawingIdPrefix,
	moveLabel,
	movePole,
	pathPalette,
	renderAnnotation,
	renderDrawing,
	renderPole,
} from "../utils/symbolDrawing"
import { currentSurroundings, FormulaElement } from "./modelComponent"
import { TwoPointComponent } from "./twoPointComponent"

/** A voltage or a current on the canvas: its label and then its lines */
class AnnotationElement {
	private readonly label = new FormulaElement()
	private lines: SVG.G | null = null
	public group: SVG.G | null = null

	/** @returns whether there is another group now */
	public show(tex: string): boolean {
		if (!this.label.show(tex)) {
			return false
		}
		this.group?.remove()
		this.group = null
		this.lines = null
		if (this.label.element) {
			this.label.element.fill(defaultStroke)
			this.group = new SVG.G()
			this.group.add(this.label.element)
		}
		return true
	}

	public place(annotation: Annotation | null, start: PathSymbol["points"][0]) {
		this.lines?.remove()
		this.lines = null
		if (annotation && this.group) {
			this.lines = renderAnnotation(annotation, start)
			this.group.add(this.lines)
			moveLabel(this.label.element, annotation.label, start)
		}
	}
}

/** A path symbol from `model/kinds/pathSymbol.ts` on the canvas */
export class PathSymbolComponent extends TwoPointComponent<PathSymbol> {
	static {
		// also for short and open
		CircuitComponent.jsonSaveMap.set("path", PathSymbolComponent)
	}
	private readonly kind: PathSymbolKind
	private layout: PathSymbolLayout
	private matrix: SVG.Matrix
	private readonly idPrefix = createDrawingIdPrefix()

	private readonly leads: SVG.Line[]
	/** Wider than the leads, to grab them */
	private readonly dragLeads: SVG.Line[]
	private readonly selectionLeads: SVG.Line[]
	private readonly selectionRect: SVG.Rect
	private readonly label = new FormulaElement()
	private readonly voltage = new AnnotationElement()
	private readonly current = new AnnotationElement()
	/** By the keys of the poles in the layout */
	private poles = new Map<string, SVG.Element>()

	constructor(public readonly referenceSymbol: ComponentSymbol) {
		super()
		this.kind = pathSymbolKind(referenceSymbol.component)
		this.displayName = referenceSymbol.displayName
		const origin = { x: 0, y: 0 }
		this.data = this.kind.create([origin, origin])

		const { canvas } = CanvasController.instance
		const createLines = (stroke: SVG.StrokeData) => [0, 1].map(() => canvas.line().fill("none").stroke(stroke))
		this.componentVisualization = canvas.group()
		this.leads = createLines({ color: defaultStroke })
		this.dragLeads = createLines({ width: selectionSize, color: "transparent" })
		for (const element of [this.componentVisualization, ...this.leads, ...this.dragLeads]) {
			this.visualization.add(element)
		}
		this.visualization.hide()

		this.selectionElement.remove()
		this.selectionElement = canvas.group()
		this.selectionRect = canvas.rect(0, 0).fill("none")
		this.selectionLeads = [0, 1].map(() => canvas.line().fill("none"))
		for (const element of [this.selectionRect, ...this.selectionLeads]) {
			this.selectionElement.add(element)
		}
		this.selectionElement.hide()

		this.redraw()
	}

	protected read(saved: SavedFields) {
		return this.kind.read(saved)
	}
	protected write() {
		return this.kind.write(this.data)
	}
	protected createRows(isTaken: (name: string) => boolean) {
		return this.kind.rows(this.data, this.layout, isTaken)
	}

	/** Options of the file that this version doesn't offer, as text, or "" */
	public get otherOptions(): string {
		return this.kind.describeOtherOptions(this.data)
	}
	public get otherOptionsDrawn(): boolean {
		return this.layout.otherDrawn
	}

	/** From the coordinates of the drawing to world coordinates */
	public getTransformMatrix(): SVG.Matrix {
		return this.matrix
	}

	protected redraw(): void {
		const previous = this.layout
		const layout = this.kind.layout(this.data, currentSurroundings(), previous)
		this.layout = layout
		this.matrix = new SVG.Matrix(layout.matrix)
		this.position = new SVG.Point(middleOf(this.data))

		if (layout.drawing !== previous?.drawing) {
			const { mid, size } = layout.geometry
			const box = new SVG.Box(0, 0, size.x, size.y)
			renderDrawing(
				this.componentVisualization,
				layout.drawing,
				pathPalette,
				new SVG.Point(mid),
				box,
				this.idPrefix
			)
			this.createSnapPoints()
		}
		this.componentVisualization.transform(this.matrix)

		layout.leads.forEach(([from, to], i) => {
			this.leads[i].stroke({ width: lineWidthOf(this.data) * PX })
			for (const line of [this.leads[i], this.selectionLeads[i], this.dragLeads[i]]) {
				line.plot(from.x, from.y, to.x, to.y)
			}
		})
		this.recalculateResizePoints()
		this.drawTexts()
		this.drawColors()

		this._bbox = this.visualization.bbox()
		this.recalculateSelectionVisuals()
		this.recalculateSnappingPoints()
	}

	/** The label, the voltage, the current and the poles */
	private drawTexts() {
		const { label, voltage, current } = this.data
		const { layout } = this
		const [start] = this.data.points

		const newPoles = new Map(
			layout.poles.map(({ key, name, drawing }) => [key, this.poles.get(key) ?? renderPole(name, drawing)])
		)
		const arePolesNew = [...newPoles.keys()].join() !== [...this.poles.keys()].join()
		for (const [key, pole] of this.poles) {
			if (!newPoles.has(key)) {
				pole.remove()
			}
		}
		this.poles = newPoles
		layout.poles.forEach(({ key, at }) => movePole(this.poles.get(key), at))

		const areNew = [
			this.label.show(label.value),
			this.voltage.show(voltage.label),
			this.current.show(current.label),
			arePolesNew,
		]
		if (areNew.includes(true)) {
			// always in the same order
			const elements = [this.label.element, this.voltage.group, this.current.group, ...this.poles.values()]
			elements.forEach((element) => element && this.visualization.add(element))
		}
		if (this.label.element) {
			if (layout.label) {
				moveLabel(this.label.element, layout.label, start)
			}
			this.label.element.fill(label.color ?? defaultStroke)
		}
		this.voltage.place(layout.voltage, start)
		this.current.place(layout.current, start)
	}

	/** See WithSymbolColors */
	private drawColors() {
		const { drawColor, fillColor } = this.data
		setColorVariable(this.componentVisualization, "--stroke-color", drawColor)
		setColorVariable(this.componentVisualization, "--fill-color", fillColor)
		// CircuiTikZ draws the poles of a path with the path's color, and fills open poles with its fill color instead of
		// the background. The arrow tips have the color of the component, too.
		for (const element of [...this.poles.values(), this.voltage.group, this.current.group]) {
			if (element) {
				setColorVariable(element, "--stroke-color", drawColor)
				setColorVariable(element, "--background-color", fillColor)
			}
		}
	}

	/** First the two ends, then the pins */
	private createSnapPoints() {
		const { pins, mid } = this.layout.geometry
		const pinPoints = this.snappingPoints?.slice(2)
		const positions = pins.map(({ point }) => new SVG.Point(point).add(new SVG.Point(mid)))
		if (pinPoints?.length === pins.length && pins.every(({ name }, i) => name === pinPoints[i].anchorName)) {
			// The same objects as long as it has the same pins: a drag or a group keeps the ones it started with
			positions.forEach((position, i) => pinPoints[i].updateRelPosition(position))
		} else {
			this.snappingPoints = [
				...[0, 1].map(() => new SnapPoint(this, null, new SVG.Point(0, 0))),
				...pins.map(({ name }, i) => new SnapPoint(this, name, positions[i])),
			]
		}
	}

	public recalculateSnappingPoints(): void {
		const toLocal = this.matrix.inverse()
		this.data.points.forEach((point, i) =>
			this.snappingPoints[i].updateRelPosition(new SVG.Point(point).transform(toLocal))
		)
		super.recalculateSnappingPoints(this.matrix)
	}

	protected recalculateSelectionVisuals(): void {
		// not the bounding box of the element, which is wrong in Safari
		const { x, y } = this.layout.geometry.size
		this.selectionRect
			.center(x / 2, y / 2)
			.size(x + selectedBoxWidth, y + selectedBoxWidth)
			.transform(this.matrix)
	}

	public flip(horizontal: boolean): void {
		this.change(this.kind.flip(this.data, horizontal))
	}

	public copyForPlacement(): PathSymbolComponent {
		return new PathSymbolComponent(this.referenceSymbol)
	}

	/** Colors are CSS variables, which change with the theme. It is drawn again if the global defaults changed. */
	public updateTheme(): void {
		if (this.kind.layout(this.data, currentSurroundings(), this.layout).key !== this.layout.key) {
			this.update()
		}
	}

	protected applyJson(saved: ComponentSaveObject): void {
		super.applyJson(saved)
		this.visualization.show()
	}

	public static fromJson(saved: ComponentSaveObject & { id: string }): CircuitComponent {
		const LineComponent = LineBipoleComponent.byId.get(saved.id)
		if (LineComponent) {
			return new LineComponent()
		}
		const symbol = MainController.instance.symbols.find((symbol) => symbol.tikzName == saved.id)
		return symbol ? new PathSymbolComponent(symbol) : null
	}

	public toTikzString(): string {
		return this.kind.tikz(this.data, this.layout)
	}

	/** Whether the selection touches a lead or the box of the symbol, or is inside of the box */
	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		if (this.leads.some((lead) => lineRectIntersection(lead, selectionRectangle))) {
			return true
		}
		const { x, y } = this.layout.geometry.size
		const corners = [
			[0, 0],
			[x, 0],
			[x, y],
			[0, y],
		].map(([x, y]) => new SVG.Point(x, y).transform(this.matrix))
		if (corners.every((corner) => pointInsideRect(corner, selectionRectangle))) {
			return true
		}
		const middle = new SVG.Point(selectionRectangle.cx, selectionRectangle.cy)
		let isInside = true
		for (const [i, p1] of corners.entries()) {
			const p2 = corners[(i + 1) % corners.length]
			const edge: [[number, number], [number, number]] = [
				[p1.x, p1.y],
				[p2.x, p2.y],
			]
			if (lineRectIntersection(edge, selectionRectangle)) {
				return true
			}
			isInside &&= p2.sub(p1).rotate(-90).dot(middle.sub(p1)) > 0
		}
		return isInside
	}
}
