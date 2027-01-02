import { type LibraryComponent, pinsOf } from "../../ctikz/library.ts"
import { documentOptions, drawPathSymbol, type NodeDrawing } from "../../ctikz/nodeDrawing.ts"
import { type Component, createId } from "../component.ts"
import { type DrawingGeometry, drawSafely, geometryOf } from "../drawing.ts"
import { type DataOf, readFeatures, type SavedFields, writeFeatures } from "../feature.ts"
import { current, currentRows, currentTikz } from "../features/current.ts"
import { lineWidth, lineWidthOf, lineWidthRow, lineWidthTikz } from "../features/lineWidth.ts"
import { nameRows, tikzName } from "../features/name.ts"
import { orientation, orientationRows, orientationTikz } from "../features/orientation.ts"
import { pathLabel, pathLabelRows, pathLabelTikz } from "../features/pathLabel.ts"
import { drawPoles, poles, polesRows, polesTikz } from "../features/poles.ts"
import { pathScale, pathScaleRow, pathScaleTikz } from "../features/scale.ts"
import { symbolColors, symbolColorsRows, symbolColorsTikz } from "../features/symbolColors.ts"
import { symbolOptions, type WithSymbolOptions } from "../features/symbolOptions.ts"
import * as twoPoints from "../geometry/twoPoints.ts"
import { voltage, voltageRows, voltageTikz } from "../features/voltage.ts"
import { header, type Row } from "../rows.ts"
import type { Surroundings } from "../surroundings.ts"
import { buildTikzStringFromPathCommand } from "../tikz.ts"
import { type Matrix, placementMatrix, rounded, transformed, type Vector } from "../values.ts"
import { isBackward, type PathTexts, placePathTexts } from "./pathTexts.ts"

/** The features that are the same for all symbols */
type CommonData = DataOf<
	[
		typeof twoPoints.twoPoints,
		typeof pathLabel,
		typeof pathScale,
		typeof poles,
		ReturnType<typeof symbolColors>,
		typeof lineWidth,
		typeof tikzName,
		typeof voltage,
		typeof current,
		typeof orientation,
	]
>

/** A component of the library between two points, e.g. a resistor */
export interface PathSymbol extends Component, CommonData, WithSymbolOptions {
	readonly kind: "path"
	/** The path style, e.g. "american resistor" */
	readonly symbol: string
}

/** What is drawn of a path symbol, and where */
export interface PathSymbolLayout extends PathTexts {
	/** What the symbol was drawn from. The drawing, its geometry and the pins are the same objects as long as it is. */
	key: string
	drawing: NodeDrawing
	geometry: DrawingGeometry
	/** Where the leads end, in the box of the drawing */
	leadEnds: [Vector, Vector]
	/** Whether the drawing code knows the options that the panel doesn't offer. It is drawn without them otherwise. */
	otherDrawn: boolean

	/** From the box of the drawing to the canvas */
	matrix: Matrix
	/** From the two points to the symbol */
	leads: [Line, Line]
}

type Line = [from: Vector, to: Vector]

/** The functions of the path symbols with one path style */
function createPathSymbolKind(symbol: LibraryComponent) {
	const style = symbol.id
	const options = symbolOptions(symbol)
	// in the order of the save file
	const features = [
		twoPoints.twoPoints,
		pathLabel,
		{ fields: ["id"], read: () => ({ symbol: style }), write: () => ({ id: style }) },
		pathScale,
		poles,
		symbolColors(symbol.fillable),
		lineWidth,
		tikzName,
		voltage,
		current,
		options,
		orientation,
	]
	/** The options of a new component: the first one of each choice that can't be empty */
	const defaultOptions = symbol.choices.flatMap((choice) => (choice.selectNone ? [] : [choice.options[0].name]))

	function read(saved: SavedFields): PathSymbol {
		const { data, unknown } = readFeatures(features, saved, ["type", "selected"])
		return { id: createId(), kind: "path", unknown, ...(data as Omit<PathSymbol, "id" | "kind" | "unknown">) }
	}

	return {
		symbol,
		read,

		create: (points: PathSymbol["points"]): PathSymbol => read({ points }),

		write: (component: PathSymbol): Record<string, unknown> => ({
			...structuredClone(component.unknown),
			type: "path",
			...writeFeatures(features, component),
		}),

		flip: (component: PathSymbol, horizontal: boolean): Partial<PathSymbol> => ({
			...twoPoints.flip(component, horizontal),
			mirror: !component.mirror,
		}),

		describeOtherOptions: options.describeOther,

		/** @param previous the last one of this component. Its parts are used again where nothing changed, e.g. in a drag. */
		layout(component: PathSymbol, surroundings: Surroundings, previous?: PathSymbolLayout): PathSymbolLayout {
			const { points, mirror, invert, scale } = component
			const direction = twoPoints.directionOf(component)
			const placement = {
				mirror,
				invert,
				scale,
				voltageConvention: surroundings.settings.voltageConvention,
				lineWidth: lineWidthOf(component),
			}
			const offered = options.offeredTikz(component)
			const all = options.tikz(component)
			// the drawing only needs to know if there is a fill color, the canvas sets the variable
			const fill = component.fillColor === null ? null : "var(--fill-color)"

			// Some drawings depend on the direction of the path, e.g. because the text in them is always upright
			const keyOf = (oriented: boolean) => {
				const { mirror, ...always } = placement
				return JSON.stringify([
					all,
					fill,
					always,
					oriented ? [rounded(direction), mirror] : null,
					documentOptions.defaults,
				])
			}
			let symbolPart: Pick<PathSymbolLayout, "key" | "drawing" | "geometry" | "leadEnds" | "otherDrawn">
			if (previous?.key === keyOf(previous?.drawing.oriented ?? false)) {
				symbolPart = previous
			} else {
				const draw = (names: string[]) =>
					drawPathSymbol(style, names, fill, { ...placement, direction: rounded(direction) })
				const complete = all.length > offered.length ? draw(all) : null
				const drawing = complete ?? drawSafely(style, offered, defaultOptions, { x: scale, y: scale }, draw)
				const geometry = geometryOf(drawing, pinsOf(symbol, options.inEffect(component)))
				const leadEnd = (anchor: string) => {
					const { x, y } = drawing.anchor(anchor) ?? { x: 0, y: 0 }
					return { x: x + geometry.mid.x, y: y + geometry.mid.y }
				}
				symbolPart = {
					key: keyOf(drawing.oriented),
					drawing,
					geometry,
					leadEnds: [leadEnd(drawing.start), leadEnd(drawing.end)],
					otherDrawn: complete !== null || all.length === offered.length,
				}
			}
			const { key, drawing, geometry, leadEnds, otherDrawn } = symbolPart

			const matrix = placementMatrix(
				geometry.mid,
				// the size is already part of the drawing: like in CircuiTikZ, its lines keep their width
				{ x: invert ? -1 : 1, y: mirror ? -1 : 1 },
				direction,
				twoPoints.middleOf(component)
			)
			const ends = leadEnds.map((end) => transformed(end, matrix))
			const [first, second] = invert ? [ends[1], ends[0]] : ends

			return {
				key,
				drawing,
				geometry,
				leadEnds,
				otherDrawn,
				matrix,
				leads: [
					[points[0], first],
					[points[1], second],
				],
				poles: drawPoles(component, placement.lineWidth, options.toSaved(component), previous?.poles),
				...placePathTexts(component, style, otherDrawn ? all : offered, placement, surroundings, previous),
			}
		},

		tikz(component: PathSymbol, { path }: Pick<PathSymbolLayout, "path">): string {
			return buildTikzStringFromPathCommand({
				options: ["draw", ...lineWidthTikz(component)],
				coordinates: [...component.points],
				connectors: [
					{
						options: [
							style,
							...options.tikz(component),
							// Only for the symbol: as options of \draw, they would also color the leads
							...symbolColorsTikz(component, "color"),
							...orientationTikz(component),
							...polesTikz(component),
							...pathScaleTikz(component),
							...pathLabelTikz(component),
							...voltageTikz(component, style),
							...currentTikz(component, path, isBackward(component, path)),
						],
						name: component.name,
					},
				],
				additionalNodes: [],
			})
		},

		/** @param isTaken whether another component has a name */
		rows(
			component: PathSymbol,
			{ path, otherDrawn }: Pick<PathSymbolLayout, "path" | "otherDrawn">,
			isTaken: (name: string) => boolean
		): Row<PathSymbol>[] {
			const colors = symbolColorsRows(component, symbol.fillable)
			const isStroke = ({ category }: { category: string }) => category === "stroke"
			return [
				pathScaleRow(component),
				...orientationRows(component),
				...pathLabelRows(component),
				...polesRows(component),
				...colors.filter(isStroke),
				lineWidthRow(component),
				...colors.filter((row) => !isStroke(row)),
				...nameRows(component, isTaken),
				...voltageRows(component, style, path),
				...currentRows(component, path),
				...options.rows(component, otherDrawn),
				header("info", "Info"),
				{ type: "info", id: "", category: "info", label: "ID", value: style },
			]
		},
	}
}

export type PathSymbolKind = ReturnType<typeof createPathSymbolKind>

const kinds = new Map<LibraryComponent, PathSymbolKind>()

export function pathSymbolKind(symbol: LibraryComponent): PathSymbolKind {
	let kind = kinds.get(symbol)
	if (!kind) {
		kind = createPathSymbolKind(symbol)
		kinds.set(symbol, kind)
	}
	return kind
}
