// The handles of labels, voltages and currents. Each one is a point or a text on the canvas that a number row of the panel
// moves. So dragging it changes the same value, with the same limits.

import type { TextPlacement, VoltageAnnotation } from "../ctikz/annotations.ts"
import { PX } from "../ctikz/svg.ts"
import type { Editor } from "../editor/editor.ts"
import { DEFAULT_DIRECTION, directionEntries } from "../model/directions.ts"
import { currentRows } from "../model/features/current.ts"
import { nodeLabelRows, offsetOfLabel, type WithNodeLabel } from "../model/features/nodeLabel.ts"
import { pathLabelRows } from "../model/features/pathLabel.ts"
import { voltageRows } from "../model/features/voltage.ts"
import type { AnyComponent } from "../model/kinds/components.ts"
import { ellipseKind } from "../model/kinds/ellipse.ts"
import { polygonKind } from "../model/kinds/polygon.ts"
import { rectangleKind } from "../model/kinds/rectangle.ts"
import type { Row } from "../model/rows.ts"
import { add, rotated, scaled, sub, type Vector } from "../model/values.ts"

export interface AnnotationHandle {
	/** The same one as long as the component has this handle */
	readonly id: string
	/** The corners of a text, or a single point, on the canvas */
	readonly points: readonly Vector[]
	/**
	 * The new fields of the component
	 *
	 * @param delta how far the mouse was moved since the handle was made
	 * @param isFree whether the value isn't rounded to the steps of the slider
	 */
	moved(delta: Vector, isFree: boolean): Partial<AnyComponent>
}

type PathComponent = Extract<AnyComponent, { kind: "path" }>
type LabeledComponent = Extract<AnyComponent, { kind: "node" | "rect" | "ellipse" | "polygon" }>
type NumberRow = Extract<Row<any>, { type: "number" | "defaultNumber" }>
/** Where the points of a handle are if the component has this data. Empty if they aren't shown. */
type Locate<C> = (component: C) => Vector[]

/** What the component shows beside it can be dragged */
export function annotationHandles(editor: Editor, component: AnyComponent): AnnotationHandle[] {
	switch (component.kind) {
		case "path":
			return pathHandles(editor, component)
		case "node":
		case "rect":
		case "ellipse":
		case "polygon":
			return component.label.value === "" ? [] : [nodeLabelHandle(editor, component)]
		default:
			return []
	}
}

const middleOf = (points: readonly Vector[]): Vector => scaled(points.reduce(add), 1 / points.length)
const dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y

/** How the value of a row follows the mouse: its points move along a line. Null if the value moves nothing. */
function follow<C extends AnyComponent>(component: C, row: NumberRow, locate: Locate<C>) {
	const value: number = row.type === "number" ? row.value : (row.value ?? row.inherited)
	const { min, max } = row.typed
	const at = (value: number) => locate({ ...component, ...row.set(value) })
	const points = at(value)
	if (points.length === 0) return null
	const change = value + 0.01 > max ? -0.01 : 0.01
	const perUnit = scaled(sub(middleOf(at(value + change)), middleOf(points)), 1 / change)
	const length = dot(perUnit, perUnit)
	if (length < 1e-4) return null
	return {
		points,
		moved(delta: Vector, isFree: boolean, lowest = min): Partial<C> {
			const step = isFree ? 0.001 : row.slider.step
			const wanted = Math.round((value + dot(delta, perUnit) / length) / step) * step
			return row.set(Number(Math.min(max, Math.max(lowest, wanted)).toFixed(6)))
		},
	}
}

/** The corners of a text, from the start of its baseline */
function cornersOf(editor: Editor, text: string, start: Vector, rotation = 0): Vector[] {
	const { w, h, d } = editor.measure.label(text)
	const corners = [
		{ x: 0, y: -h },
		{ x: w, y: -h },
		{ x: w, y: d },
		{ x: 0, y: d },
	]
	return corners.map((corner) => add(start, rotated(scaled(corner, PX), rotation)))
}

function pathHandles(editor: Editor, component: PathComponent): AnnotationHandle[] {
	const { path } = editor.layouts.try(component)
	const { voltage, current } = component
	const rows: Row<any>[] = [
		...pathLabelRows(component),
		...(voltage ? voltageRows({ voltage }, component.symbol, path) : []),
		...(current ? currentRows({ current }, path) : []),
	]
	const handle = (id: string, rowId: string, locate: Locate<PathComponent>): AnnotationHandle[] => {
		const row = rows.find((row) => row.id === rowId) as NumberRow | undefined
		const following = row && follow(component, row, locate)
		return following ? [{ id, ...following }] : []
	}
	/** From pt with y up, relative to the first point */
	const onCanvas = ({ points: [start] }: PathComponent, { x, y }: Vector): Vector =>
		add(start, { x: x * PX, y: -y * PX })
	type Part = "label" | "voltage" | "current"
	const text =
		(part: Part): Locate<PathComponent> =>
		(component) => {
			const layout = editor.layouts.try(component)
			const place: TextPlacement | null | undefined = part === "label" ? layout.label : layout[part]?.label
			const value = part === "label" ? component.label.value : component[part]?.label
			return place && value ? cornersOf(editor, value, onCanvas(component, place), place.rotation) : []
		}
	const pointOfVoltage =
		(pick: (voltage: VoltageAnnotation) => Vector | undefined): Locate<PathComponent> =>
		(component) => {
			const { voltage } = editor.layouts.try(component)
			const point = voltage && pick(voltage)
			return point ? [onCanvas(component, point)] : []
		}
	const middle = pointOfVoltage((voltage) => voltage.middle)
	const start = pointOfVoltage(({ ends }) => ends[0])
	const end = pointOfVoltage(({ ends }) => ends[1])
	return [
		...handle("label", "label:gap", text("label")),
		...handle("voltage", "voltage:shift", text("voltage")),
		...handle("current", "current:distance", text("current")),
		...handle("voltage bump", "voltage:bump", middle),
		...handle("voltage start", "voltage:distance", start),
		...handle("voltage end", "voltage:distance", end),
	]
}

/** The label beside a node goes to the direction that is closest to the mouse, and to the distance there */
function nodeLabelHandle(editor: Editor, component: LabeledComponent): AnnotationHandle {
	const locate: Locate<LabeledComponent> = (component) => {
		const { w, h, d } = editor.measure.label(component.label.value)
		const box = { min: { x: 0, y: -h * PX }, max: { x: w * PX, y: d * PX } }
		const place = placeOfLabel(editor, component)
		return place ? cornersOf(editor, component.label.value, offsetOfLabel(component, place, box)) : []
	}
	/** An anchor that was chosen belongs to the direction. With it, a label on the other side would cover the component. */
	const withPosition = (position: string): LabeledComponent => {
		const { label } = component
		const anchor = position === label.position ? label.anchor : DEFAULT_DIRECTION
		return { ...component, label: { ...label, position, anchor } }
	}
	const points = locate(component)
	return {
		id: "label",
		points,
		moved(delta, isFree) {
			const target = add(middleOf(points), delta)
			let best: { label: WithNodeLabel["label"]; distance: number } | null = null
			// the one that it has first: it stays if another one isn't closer
			for (const key of [component.label.position, ...directionEntries.map(({ key }) => key)]) {
				const candidate = withPosition(key)
				const gap = nodeLabelRows(candidate).find(({ id }) => id === "label:gap") as NumberRow
				const following = follow(candidate, gap, locate)
				const toMouse = sub(target, middleOf(locate(candidate)))
				// the other side is another direction, not a negative distance
				const lowest = Math.min(0, component.label.distance.value)
				const moved = { ...candidate, ...following?.moved(toMouse, isFree, lowest) } as LabeledComponent
				const rest = sub(target, middleOf(locate(moved)))
				const distance = Math.sqrt(dot(rest, rest))
				if (!best || distance < best.distance - 0.5) best = { label: moved.label, distance }
			}
			return { label: best!.label } as Partial<AnyComponent>
		},
	}
}

function placeOfLabel(editor: Editor, component: LabeledComponent) {
	switch (component.kind) {
		case "node":
			return editor.layouts.try(component).label
		case "rect":
			return rectangleKind.layout(component).label
		case "ellipse":
			return ellipseKind.layout(component).label
		case "polygon":
			return polygonKind.layout(component).label
	}
}
