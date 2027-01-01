import * as SVG from "@svgdotjs/svg.js"
import { defaultStroke } from "../../model/color"
import type { Annotation } from "../../ctikz/annotations"
import type { WithCurrent } from "../../model/features/current"
import type { WithPathLabel } from "../../model/features/pathLabel"
import type { WithSymbolColors } from "../../model/features/symbolColors"
import type { WithVoltage } from "../../model/features/voltage"
import type { TwoPoints } from "../../model/geometry/twoPoints"
import type { PathTexts } from "../../model/kinds/pathTexts"
import { moveLabel, movePole, renderAnnotation, renderPole, setColorVariable } from "../symbolDrawing"
import { FormulaElement } from "./formulas"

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

	public place(annotation: Annotation | null, start: TwoPoints["points"][0]) {
		this.lines?.remove()
		this.lines = null
		if (annotation && this.group) {
			this.lines = renderAnnotation(annotation, start)
			this.group.add(this.lines)
			moveLabel(this.label.element, annotation.label, start)
		}
	}
}

/** The label, the voltage, the current and the poles of a path component on the canvas */
export class PathTextsElements {
	private readonly label = new FormulaElement()
	private readonly voltage = new AnnotationElement()
	private readonly current = new AnnotationElement()
	/** By the keys of the poles in the layout */
	private poles = new Map<string, SVG.Element>()

	/** @param parent the elements are added to it */
	constructor(private readonly parent: SVG.Element) {}

	public show(
		data: TwoPoints & WithPathLabel & WithSymbolColors & Partial<WithVoltage & WithCurrent>,
		layout: PathTexts
	) {
		const { label, voltage, current } = data
		const [start] = data.points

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
			this.voltage.show(voltage?.label ?? ""),
			this.current.show(current?.label ?? ""),
			arePolesNew,
		]
		if (areNew.includes(true)) {
			// always in the same order
			const elements = [this.label.element, this.voltage.group, this.current.group, ...this.poles.values()]
			elements.forEach((element) => element && this.parent.add(element))
		}
		if (this.label.element) {
			if (layout.label) {
				moveLabel(this.label.element, layout.label, start)
			}
			this.label.element.fill(label.color ?? defaultStroke)
		}
		this.voltage.place(layout.voltage, start)
		this.current.place(layout.current, start)

		// CircuiTikZ draws the poles of a path with the path's color, and fills open poles with its fill color instead of
		// the background. The arrow tips have the color of the component, too.
		for (const element of [...this.poles.values(), this.voltage.group, this.current.group]) {
			if (element) {
				setColorVariable(element, "--stroke-color", data.drawColor)
				setColorVariable(element, "--background-color", data.fillColor)
			}
		}
	}
}
