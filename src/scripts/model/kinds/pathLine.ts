import { type Component, createId } from "../component.ts"
import { type DataOf, readFeatures, type SavedFields, writeFeatures } from "../feature.ts"
import { current, currentRows, currentTikz, type WithCurrent } from "../features/current.ts"
import { lineWidth, lineWidthOf, lineWidthRow, lineWidthTikz } from "../features/lineWidth.ts"
import { nameRows, tikzName } from "../features/name.ts"
import { pathLabel, pathLabelRows, pathLabelTikz } from "../features/pathLabel.ts"
import { drawPoles, poles, polesRows, polesTikz } from "../features/poles.ts"
import { pathScale, pathScaleRow, pathScaleTikz } from "../features/scale.ts"
import { symbolColors, symbolColorsRows, symbolColorsTikz } from "../features/symbolColors.ts"
import { voltage, voltageRows, voltageTikz, type WithVoltage } from "../features/voltage.ts"
import * as twoPoints from "../geometry/twoPoints.ts"
import { header, type Row } from "../rows.ts"
import type { Surroundings } from "../surroundings.ts"
import { buildTikzStringFromPathCommand } from "../tikz.ts"
import { isBackward, type PathTexts, placePathTexts } from "./pathTexts.ts"

type CommonData = DataOf<
	[
		typeof twoPoints.twoPoints,
		typeof pathLabel,
		typeof pathScale,
		typeof poles,
		ReturnType<typeof symbolColors>,
		typeof lineWidth,
		typeof tikzName,
	]
>

/**
 * CircuiTikZ's `short` and `open`: there is only a line between the two points, or nothing. The scale is for the poles
 * and the arrows. A short can have a current and an open a voltage.
 */
export interface PathLine extends Component, CommonData, Partial<WithVoltage>, Partial<WithCurrent> {
	readonly kind: "path"
	readonly symbol: "short" | "open"
}

function createPathLineKind(style: PathLine["symbol"]) {
	// in the order of the save file
	const features = [
		twoPoints.twoPoints,
		pathLabel,
		{ fields: ["id"], read: () => ({ symbol: style }), write: () => ({ id: style }) },
		pathScale,
		poles,
		// there is nothing to fill
		symbolColors(false),
		lineWidth,
		tikzName,
		style === "short" ? current : voltage,
	]

	function read(saved: SavedFields): PathLine {
		const { data, unknown } = readFeatures(features, saved, ["type", "selected"])
		return { id: createId(), kind: "path", unknown, ...(data as Omit<PathLine, "id" | "kind" | "unknown">) }
	}

	return {
		read,

		create: (points: PathLine["points"]): PathLine => read({ points }),

		write: (component: PathLine): Record<string, unknown> => ({
			...structuredClone(component.unknown),
			type: "path",
			...writeFeatures(features, component),
		}),

		/** @param previous the last one of this component, its parts are used again where nothing changed */
		layout(component: PathLine, surroundings: Surroundings, previous?: PathTexts): PathTexts {
			const placement = {
				mirror: false,
				invert: false,
				scale: component.scale,
				voltageConvention: surroundings.settings.voltageConvention,
				lineWidth: lineWidthOf(component),
			}
			return {
				poles: drawPoles(component, placement.lineWidth, {}, previous?.poles),
				...placePathTexts(component, style, [], placement, surroundings, previous),
			}
		},

		tikz: (component: PathLine, { path }: Pick<PathTexts, "path">): string =>
			buildTikzStringFromPathCommand({
				options: [
					"draw",
					...lineWidthTikz(component),
					// in `to[…]`, only the poles and the arrow tips would get the color, not the line
					...symbolColorsTikz(component, "draw"),
				],
				coordinates: [...component.points],
				connectors: [
					{
						options: [
							style,
							...polesTikz(component),
							...pathScaleTikz(component),
							...pathLabelTikz(component),
							...(component.voltage ? voltageTikz({ voltage: component.voltage }, style) : []),
							...(component.current ?
								currentTikz({ current: component.current }, path, isBackward(component, path))
							:	[]),
						],
						name: component.name,
					},
				],
				additionalNodes: [],
			}),

		/** @param isTaken whether another component has a name */
		rows: (
			component: PathLine,
			{ path }: Pick<PathTexts, "path">,
			isTaken: (name: string) => boolean
		): Row<PathLine>[] => [
			pathScaleRow(component),
			...pathLabelRows(component),
			...polesRows(component),
			...symbolColorsRows(component, false),
			lineWidthRow(component),
			...nameRows(component, isTaken),
			...(component.voltage ? voltageRows({ voltage: component.voltage }, style, path) : []),
			...(component.current ? currentRows({ current: component.current }, path) : []),
			header("info", "Info"),
			{ type: "info", id: "", category: "info", label: "ID", value: style },
		],
	}
}

export const pathLineKinds = { short: createPathLineKind("short"), open: createPathLineKind("open") }

export const isPathLine = (style: string): style is PathLine["symbol"] => Object.hasOwn(pathLineKinds, style)
