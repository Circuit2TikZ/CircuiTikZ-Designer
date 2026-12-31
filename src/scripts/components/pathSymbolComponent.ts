import * as SVG from "@svgdotjs/svg.js"
import {
	CanvasController,
	ComponentSymbol,
	MainController,
	SnapPoint,
	BooleanProperty,
	SectionHeaderProperty,
	defaultStroke,
	CircuitComponent,
	PropertyCategories,
	SavedOptions,
	Nameable,
	CircuitikzTo,
	Voltageable,
	Currentable,
	SymbolColorable,
	BipoleComponent,
	BipoleSaveObject,
	SymbolOptionProperties,
	LineBipoleComponent,
	LineWidthable,
	OptionValue,
	poleChoices,
} from "../internal"
import { documentOptions, drawPathSymbol, keysRead } from "../ctikz/nodeDrawing"
import { isKnownDefault, tikzOption } from "../ctikz/optionSwitches"
import { PX } from "../ctikz/svg"
import { lineRectIntersection, pointInsideRect, selectedBoxWidth, selectionSize } from "../utils/selectionHelper"
import {
	createDrawingIdPrefix,
	drawComponent,
	pathPalette,
	renderDrawing,
	geometryOfPathDrawing,
	type PathSymbolGeometry,
} from "../utils/symbolDrawing"

export type PathSymbolSaveObject = BipoleSaveObject & {
	mirror?: boolean
	invert?: boolean
	options?: SavedOptions
}

export class PathSymbolComponent extends Currentable(
	Voltageable(Nameable(LineWidthable(SymbolColorable(BipoleComponent))))
) {
	static {
		// also for short and open
		CircuitComponent.jsonSaveMap.set(BipoleComponent.jsonID, PathSymbolComponent)
	}
	public referenceSymbol: ComponentSymbol

	private startLine: SVG.Line
	private endLine: SVG.Line
	private startLineSelection: SVG.Line
	private endLineSelection: SVG.Line
	private selectionRect: SVG.Rect
	private dragStartLine: SVG.Line
	private dragEndLine: SVG.Line

	private mirror: BooleanProperty
	private invert: BooleanProperty

	private symbolOptionProperties: SymbolOptionProperties
	/** the geometry of the current drawing */
	protected geometry: PathSymbolGeometry
	/** Whether the drawing depends on the direction of the path, e.g. because the text in it is always upright */
	private isOriented = false
	/** What the visualization was drawn from, to draw it again only if that changed */
	private drawnKey: string
	private readonly idPrefix = createDrawingIdPrefix()

	constructor(symbol: ComponentSymbol) {
		super(symbol.tikzName)
		this.symbolOptionProperties = new SymbolOptionProperties(symbol, this.properties, () => this.update())

		this.componentVisualization = CanvasController.instance.canvas.group()
		if (symbol.fillable) {
			this.enableFillColor()
		}

		this.displayName = symbol.displayName
		this.referenceSymbol = symbol

		this.startLine = CanvasController.instance.canvas.line().fill("none").stroke({ color: defaultStroke })
		this.endLine = this.startLine.clone(true)

		this.dragStartLine = CanvasController.instance.canvas
			.line()
			.fill("none")
			.stroke({ width: selectionSize, color: "transparent" })
		this.dragEndLine = this.dragStartLine.clone(true)

		this.selectionElement.remove()
		this.selectionElement = CanvasController.instance.canvas.group()
		this.startLineSelection = CanvasController.instance.canvas.line().fill("none")
		this.endLineSelection = CanvasController.instance.canvas.line().fill("none")
		this.selectionRect = CanvasController.instance.canvas.rect(0, 0).fill("none")
		this.selectionElement.add(this.selectionRect)
		this.selectionElement.add(this.startLineSelection)
		this.selectionElement.add(this.endLineSelection)

		this.selectionElement.hide()

		this.visualization.add(this.componentVisualization)
		this.visualization.add(this.startLine)
		this.visualization.add(this.endLine)
		this.visualization.add(this.dragStartLine)
		this.visualization.add(this.dragEndLine)
		this.visualization.hide()

		this.properties.add(
			PropertyCategories.manipulation,
			new SectionHeaderProperty("Symbol Orientation", undefined, "manipulation:header")
		)

		this.mirror = new BooleanProperty("Mirror", false, undefined, undefined, "manipulation:mirror")
		this.mirror.addChangeListener((ev) => {
			this.update()
		})
		this.properties.add(PropertyCategories.manipulation, this.mirror)

		this.invert = new BooleanProperty("Invert", false, undefined, undefined, "manipulation:invert")

		this.invert.addChangeListener((ev) => {
			this.update()
		})
		this.properties.add(PropertyCategories.manipulation, this.invert)

		this.addInfo()

		this.draw()
		this.updateSymbolColors()
	}

	/**
	 * Draws the symbol, if anything it depends on changed since the last time, and updates the geometry. Returns whether
	 * it was drawn again.
	 */
	private draw(): boolean {
		const tikzOptions = this.symbolOptions()
		// the drawing only needs to know if there is a fill color, updateSymbolColors sets the variable
		const fill = this.symbolFillColor === null ? null : "var(--fill-color)"
		// without the rounding errors of moving, which would draw it again
		const placement = { ...this.placement(), direction: Math.round(this.rotationDeg * 1e6) / 1e6 }
		const currentKey = () => {
			const { direction, mirror, ...always } = placement
			return JSON.stringify([
				tikzOptions,
				fill,
				always,
				this.isOriented ? [direction, mirror] : null,
				documentOptions.defaults,
			])
		}
		if (currentKey() === this.drawnKey) {
			return false
		}

		const size = { x: placement.scale, y: placement.scale }
		const drawing = drawComponent(
			this.referenceSymbol,
			tikzOptions,
			size,
			this.symbolOptionProperties.drawingWithOtherOptions((names) =>
				drawPathSymbol(this.referenceSymbol.tikzName, names, fill, placement)
			)
		)
		this.isOriented = drawing.oriented
		this.drawnKey = currentKey()
		// what "default" means may have changed
		this.symbolOptionProperties.updateDefaults()

		this.geometry = geometryOfPathDrawing(
			drawing,
			this.referenceSymbol.pinNames(this.symbolOptionProperties.selected)
		)
		const { mid, viewBox, pins } = this.geometry
		renderDrawing(this.componentVisualization, drawing, pathPalette, mid, viewBox, this.idPrefix)

		// The same points as long as it has the same pins: a drag or a group keeps the ones it started with
		const pinPoints = this.snappingPoints?.slice(2)
		if (pinPoints?.length === pins.length && pins.every(({ name }, i) => name === pinPoints[i].anchorName)) {
			pins.forEach(({ point }, i) => pinPoints[i].updateRelPosition(point.add(mid)))
		} else {
			this.snappingPoints = [
				...this.createEndSnapPoints(),
				...pins.map((pin) => new SnapPoint(this, pin.name, pin.point.add(mid))),
			]
		}
		return true
	}

	protected symbolOptions(): string[] {
		return this.symbolOptionProperties.tikzOptions
	}

	protected drawnSymbolOptions(): string[] {
		return this.symbolOptionProperties.drawnTikzOptions
	}

	/** The options which the poles read, e.g. `nodes width` that a pasted component keeps (keepLook.ts) */
	protected poleSettings(): string {
		const read = poleKeys()
		return Object.entries(this.symbolOptionProperties?.toJson() ?? {})
			.filter(([key, value]) => read.has(key) && isKnownDefault(key, value))
			.map(([key, value]) => tikzOption(key, value as OptionValue, false))
			.join(", ")
	}

	/** Options of the file that this version doesn't offer, as text, or "" */
	public get otherOptions(): string {
		return this.symbolOptionProperties.otherDescription
	}

	public get otherOptionsDrawn(): boolean {
		return this.symbolOptionProperties.otherDrawn
	}

	protected placement() {
		return {
			...super.placement(),
			mirror: this.mirror.value,
			invert: this.invert.value,
			lineWidth: this.lineWidth,
		}
	}

	public flip(horizontal: boolean): void {
		super.flip(horizontal)
		this.mirror.updateValue(!this.mirror.value)
	}

	protected updatePoles() {
		super.updatePoles()
		this.updateSymbolColors()
	}

	protected coloredElements(): SVG.Element[] {
		return [
			...this.poleElements,
			// their arrow tips have the color of the component
			this.voltageRendering,
			this.currentRendering,
		].filter((element) => element)
	}

	protected updateSymbol(): void {
		this.draw()
		let m = this.getTransformMatrix()
		this.componentVisualization.transform(m)

		// the leads aren't part of the generated drawing
		const leadWidth = this.lineWidth * PX
		this.startLine.stroke({ width: leadWidth })
		this.endLine.stroke({ width: leadWidth })

		let startLineEndPoint = this.geometry.start.add(this.geometry.mid).transform(m)
		let endLineStartPoint = this.geometry.end.add(this.geometry.mid).transform(m)

		if (this.invert.value) {
			;[startLineEndPoint, endLineStartPoint] = [endLineStartPoint, startLineEndPoint]
		}

		const [start, end] = this.referencePoints
		for (const line of [this.startLine, this.startLineSelection, this.dragStartLine]) {
			line.plot(start.x, start.y, startLineEndPoint.x, startLineEndPoint.y)
		}
		for (const line of [this.endLine, this.endLineSelection, this.dragEndLine]) {
			line.plot(end.x, end.y, endLineStartPoint.x, endLineStartPoint.y)
		}
	}

	protected recalculateSelectionVisuals(): void {
		if (this.selectionElement) {
			// use the saved position instead of the bounding box (bbox position fails in safari)
			let bbox = this.geometry.viewBox
			this.selectionRect
				.center(bbox.cx, bbox.cy)
				.size(bbox.w + selectedBoxWidth, bbox.h + selectedBoxWidth)
				.transform(this.getTransformMatrix())
		}
	}

	/** From the coordinates of the drawing to world coordinates */
	public getTransformMatrix(): SVG.Matrix {
		const symbolRel = this.geometry.mid
		return new SVG.Matrix({
			// the size is already part of the drawing: like in CircuiTikZ, its lines keep their width
			scaleX: this.invert.value ? -1 : 1,
			scaleY: this.mirror.value ? -1 : 1,
			translate: [-symbolRel.x, -symbolRel.y],
			origin: [symbolRel.x, symbolRel.y],
		}).lmultiply(super.getTransformMatrix())
	}

	public updateTheme() {
		super.updateTheme()
		if (this.draw() && this.referencePoints.length >= 2) {
			this.update()
		}
		this.updateSymbolColors()
	}

	public isInsideSelectionRectangle(selectionRectangle: SVG.Box): boolean {
		// if 1 of the 2 lines hanging of the symbol intersect the selection rect -> should select
		if (
			lineRectIntersection(this.startLine, selectionRectangle) ||
			lineRectIntersection(this.endLine, selectionRectangle)
		) {
			return true
		}

		const bbox = this.geometry.viewBox
		// get the corner points of the bounding box and rotate each of them to their proper positions
		const transform = this.getTransformMatrix()
		const boxPoints = [
			new SVG.Point(bbox.x, bbox.y).transform(transform),
			new SVG.Point(bbox.x2, bbox.y).transform(transform),
			new SVG.Point(bbox.x2, bbox.y2).transform(transform),
			new SVG.Point(bbox.x, bbox.y2).transform(transform),
		]

		// if all of these points are inside the selection rect -> should select
		if (boxPoints.map((value) => pointInsideRect(value, selectionRectangle)).every((value) => value)) {
			return true
		}

		//necessary to check if the complete selection rect is inside the component
		let selectionRectInside = true

		// if at least one line defined by 2 of the 4 corner points intersects the selection rect -> should select
		for (let index = 0; index < boxPoints.length; index++) {
			const p1 = boxPoints[index]
			const p2 = boxPoints[(index + 1) % boxPoints.length]
			if (
				lineRectIntersection(
					[
						[p1.x, p1.y],
						[p2.x, p2.y],
					],
					selectionRectangle
				)
			) {
				return true
			} else {
				selectionRectInside =
					selectionRectInside &&
					p2.sub(p1).rotate(-90).dot(new SVG.Point(selectionRectangle.cx, selectionRectangle.cy).sub(p1)) > 0
			}
		}

		// no intersection between the selection rect and the component or selection rect inside component
		return selectionRectInside
	}

	public toJson(): PathSymbolSaveObject {
		let data = super.toJson() as PathSymbolSaveObject
		const options = this.symbolOptionProperties.toJson()
		if (options) {
			data.options = options
		}

		if (this.mirror.value) {
			data.mirror = true
		}
		if (this.invert.value) {
			data.invert = true
		}

		return data
	}

	protected styleOptions(): string[] {
		// these are the symbol's own to[...] options rather than the enclosing \draw command's options,
		// since the latter would also color the straight wire leads connecting to the symbol; "color" (not
		// "draw") is the key that actually colors the symbol's outline in this scope, see symbolColorTikzOptions
		const options = this.symbolColorTikzOptions("color")
		if (this.mirror.value) {
			options.push("mirror")
		}
		if (this.invert.value) {
			options.push("invert")
		}
		return options
	}

	protected buildTikzAnnotations(to: CircuitikzTo): void {
		to.name = this.name.value
		super.buildTikzAnnotations(to)
	}

	public copyForPlacement(): PathSymbolComponent {
		return new PathSymbolComponent(this.referenceSymbol)
	}

	public applyJson(saveObject: PathSymbolSaveObject): void {
		super.applyJson(saveObject)
		this.symbolOptionProperties.applyJson(saveObject.options)
		this.mirror.value = saveObject.mirror ?? false
		this.invert.value = saveObject.invert ?? false
		this.finishLoading()
	}

	public static fromJson(saveObject: PathSymbolSaveObject): BipoleComponent {
		const LineComponent = LineBipoleComponent.byId.get(saveObject.id)
		if (LineComponent) {
			return new LineComponent()
		}
		const symbol = MainController.instance.symbols.find((symbol) => symbol.tikzName == saveObject.id)
		return symbol ? new PathSymbolComponent(symbol) : null
	}
}

let poleKeysCache: Set<string> | undefined
/** The keys which the poles read */
function poleKeys(): Set<string> {
	poleKeysCache ??= new Set(
		poleChoices.filter((pole) => pole.key != "none").flatMap((pole) => keysRead("node", pole.key, []))
	)
	return poleKeysCache
}
