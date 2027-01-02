import {
	type Annotation,
	createPathPlacer,
	type PlacedPath,
	type TextPlacement,
	type VoltageAnnotation,
} from "../../ctikz/annotations.ts"
import type { PathPlacement } from "../../ctikz/nodeDrawing.ts"
import { PX } from "../../ctikz/svg.ts"
import { drawPathCurrent, type WithCurrent } from "../features/current.ts"
import { placePathLabel, type WithPathLabel } from "../features/pathLabel.ts"
import type { DrawnPole } from "../features/poles.ts"
import { drawPathVoltage, voltageIsBackward, type WithVoltage } from "../features/voltage.ts"
import type { TwoPoints } from "../geometry/twoPoints.ts"
import type { Surroundings } from "../surroundings.ts"
import { rounded, type Vector } from "../values.ts"

/** What the kinds that CircuiTikZ places with `to[…]` draw beside what is between their two points */
export interface PathTexts {
	poles: DrawnPole[]
	/** The path as CircuiTikZ sees it, null if it doesn't know the component */
	path: PlacedPath | null
	placePath: ReturnType<typeof createPathPlacer>
	/** These three are relative to the first point, in pt */
	label: TextPlacement | null
	voltage: VoltageAnnotation | null
	current: Annotation | null
}

/** From the first to the second point in pt with y up, as in TikZ */
const tikzVector = ([start, end]: readonly [Vector, Vector]): Vector => ({
	x: rounded((end.x - start.x) / PX),
	y: rounded((start.y - end.y) / PX),
})

/** Whether the voltage of a component that may have one changes the default direction of its current */
export const isBackward = (component: Partial<WithVoltage>, path: PlacedPath | null): boolean =>
	path !== null && component.voltage !== undefined && voltageIsBackward({ voltage: component.voltage }, path)

/**
 * @param style the path style, e.g. "short"
 * @param options the ones that the drawing code knows
 */
export function placePathTexts(
	component: TwoPoints & WithPathLabel & Partial<WithVoltage & WithCurrent>,
	style: string,
	options: string[],
	placement: Omit<PathPlacement, "direction">,
	surroundings: Surroundings,
	previous?: PathTexts
): Omit<PathTexts, "poles"> {
	const { points, voltage, current } = component
	const placePath = previous?.placePath ?? createPathPlacer()
	const path = placePath(style, options, tikzVector(points), placement)
	return {
		placePath,
		path,
		label: path && placePathLabel(component, path, surroundings),
		voltage: path && voltage ? drawPathVoltage({ voltage }, style, path, surroundings) : null,
		current: path && current ? drawPathCurrent({ current }, path, isBackward(component, path), surroundings) : null,
	}
}
