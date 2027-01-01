import { type LibraryComponent, pinsOf } from "../../ctikz/library.ts"
import { documentOptions, drawNode, type NodeDrawing } from "../../ctikz/nodeDrawing.ts"
import type { SavedOptions } from "../../save/legacyOptions.ts"
import { type Component, createId } from "../component.ts"
import { type DrawingGeometry, drawSafely, geometryOf } from "../drawing.ts"
import { type DataOf, type Feature, readFeatures, readObject, type SavedFields, writeFeatures } from "../feature.ts"
import { bodyDiodeRow, bodyDiodeTikz, SOLID_BODY_DIODE, type WithBodyDiode } from "../features/bodyDiode.ts"
import { lineWidth, lineWidthOf, lineWidthRow, lineWidthTikz } from "../features/lineWidth.ts"
import { nameRows, tikzName } from "../features/name.ts"
import { type LabelPlace, nodeLabel, nodeLabelRows, nodeLabelTikz, placeNodeLabel } from "../features/nodeLabel.ts"
import { nodeScaleRow } from "../features/scale.ts"
import { symbolColors, symbolColorsRows, symbolColorsTikz } from "../features/symbolColors.ts"
import { symbolOptions, type WithSymbolOptions } from "../features/symbolOptions.ts"
import { flip, matrixOf, nodePlace, nodePlaceTikz } from "../geometry/nodePlace.ts"
import { header, type Row } from "../rows.ts"
import { buildTikzStringFromNodeCommand, type TikzContext } from "../tikz.ts"
import { add, type Matrix, type Vector } from "../values.ts"

/** The features that are the same for all symbols */
type CommonData = DataOf<
	[typeof tikzName, typeof nodeLabel, typeof nodePlace, ReturnType<typeof symbolColors>, typeof lineWidth]
>

/** A component of the library at one point, e.g. a transistor */
export interface NodeSymbol extends Component, CommonData, WithSymbolOptions, WithBodyDiode {
	readonly kind: "node"
	/** The name of its shape, e.g. "nmos" */
	readonly symbol: string
}

/** What is drawn of a node symbol, and where */
export interface NodeSymbolLayout {
	/** What the symbol was drawn from. The drawing, its geometry and the pins are the same objects as long as it is. */
	key: string
	drawing: NodeDrawing
	geometry: DrawingGeometry
	/** Where a label without a position of its own goes, in the box of the drawing */
	textPosition: Vector
	/** Whether the drawing code knows the options that the panel doesn't offer. It is drawn without them otherwise. */
	otherDrawn: boolean

	/** From the box of the drawing to the canvas */
	matrix: Matrix
	label: LabelPlace | null
}

/** The functions of the node symbols with one shape */
function createNodeSymbolKind(symbol: LibraryComponent) {
	const shape = symbol.id
	const options = symbolOptions(symbol)
	const hasBodyDiode = symbol.options.some(({ name }) => name === "bodydiode")
	/** Whether a body diode is drawn, also through the global defaults */
	const showsBodyDiode = (component: NodeSymbol) => hasBodyDiode && options.inEffect(component).includes("bodydiode")

	/** The save file has both in one list */
	const allOptions: Feature<WithSymbolOptions & WithBodyDiode> = {
		fields: options.fields,
		read(saved) {
			const all = (readObject(saved.options, "options") ?? {}) as SavedOptions
			const { [SOLID_BODY_DIODE]: solid, ...others } = all
			return { ...options.read({ options: others }), solidBodyDiode: hasBodyDiode && Boolean(solid) }
		},
		write(data) {
			const saved = options.toSaved(data)
			if (data.solidBodyDiode) {
				saved[SOLID_BODY_DIODE] = true
			}
			return Object.keys(saved).length > 0 ? { options: saved } : {}
		},
	}
	// in the order of the save file
	const features = [
		tikzName,
		nodeLabel,
		nodePlace,
		symbolColors(symbol.fillable),
		lineWidth,
		{ fields: ["id"], read: () => ({ symbol: shape }), write: () => ({ id: shape }) },
		allOptions,
	]
	/** The options of a new component: the first one of each choice that can't be empty */
	const defaultOptions = symbol.choices.flatMap((choice) => (choice.selectNone ? [] : [choice.options[0].name]))

	function read(saved: SavedFields): NodeSymbol {
		const { data, unknown } = readFeatures(features, saved, ["type", "selected"])
		return { id: createId(), kind: "node", unknown, ...(data as Omit<NodeSymbol, "id" | "kind" | "unknown">) }
	}

	return {
		symbol,
		read,

		/** @param preset the options of a new component, see LibraryPreset */
		create: (preset?: SavedOptions): NodeSymbol => read({ position: { x: 0, y: 0 }, options: preset }),

		write: (component: NodeSymbol): Record<string, unknown> => ({
			...structuredClone(component.unknown),
			type: "node",
			...writeFeatures(features, component),
		}),

		flip: (component: NodeSymbol, horizontal: boolean): Partial<NodeSymbol> => flip(component, horizontal),

		describeOtherOptions: options.describeOther,

		/** @param previous the last one of this component. Its parts are used again where nothing changed, e.g. in a drag. */
		layout(component: NodeSymbol, previous?: NodeSymbolLayout): NodeSymbolLayout {
			const { rotation, scale } = component
			const size = { x: Math.abs(scale.x), y: Math.abs(scale.y) }
			const width = lineWidthOf(component)
			const orientation = { rotation, scaleX: scale.x, scaleY: scale.y }
			const diode = bodyDiodeTikz(component, showsBodyDiode(component))
			const offered = [...options.offeredTikz(component), ...diode]
			const all = [...options.tikz(component), ...diode]
			// the drawing only needs to know if there is a fill color, the canvas sets the variable
			const fill = component.fillColor === null ? null : "var(--fill-color)"

			// Some drawings depend on the orientation, e.g. because the text in them is always upright
			const keyOf = (oriented: boolean) =>
				JSON.stringify([all, fill, size, oriented ? orientation : null, width, documentOptions.defaults])
			let symbolPart: Omit<NodeSymbolLayout, "matrix" | "label">
			if (previous?.key === keyOf(previous?.drawing.oriented ?? false)) {
				symbolPart = previous
			} else {
				const draw = (names: string[]) => drawNode(shape, names, fill, orientation, width)
				const complete = all.length > offered.length ? draw(all) : null
				const drawing = complete ?? drawSafely(shape, offered, defaultOptions, size, draw)
				const geometry = geometryOf(drawing, pinsOf(symbol, options.inEffect(component), drawing.params))
				const text = drawing.anchor("text") ?? drawing.anchor("center") ?? { x: 0, y: 0 }
				symbolPart = {
					key: keyOf(drawing.oriented),
					drawing,
					geometry,
					textPosition: add(text, geometry.mid),
					otherDrawn: complete !== null || all.length === offered.length,
				}
			}
			const { key, drawing, geometry, textPosition, otherDrawn } = symbolPart

			// The size is already part of the drawing, only the mirroring is left: like in LaTeX, the lines of a scaled
			// node keep their width
			const signs = { x: Math.sign(scale.x), y: Math.sign(scale.y) }
			const matrix = matrixOf({ ...component, scale: signs }, geometry.mid)
			return {
				key,
				drawing,
				geometry,
				textPosition,
				otherDrawn,
				matrix,
				label:
					component.label.value === "" ?
						null
					:	placeNodeLabel(component, {
							size: geometry.size,
							matrix,
							textPosition,
							anchor(name) {
								const point = drawing.anchor(name)
								return point && add(point, geometry.mid)
							},
						}),
			}
		},

		tikz(component: NodeSymbol, { label }: Pick<NodeSymbolLayout, "label">, context: TikzContext): string {
			const name = component.name || (label ? context.createName("N") : "")
			return buildTikzStringFromNodeCommand({
				options: [
					shape,
					...options.tikz(component),
					...bodyDiodeTikz(component, showsBodyDiode(component)),
					...symbolColorsTikz(component, "draw"),
					...nodePlaceTikz(component),
					...lineWidthTikz(component),
				],
				name,
				position: component.position,
				additionalNodes: label ? [nodeLabelTikz(component, label, name)] : [],
			})
		},

		/** @param isTaken whether another component has a name */
		rows(
			component: NodeSymbol,
			{ otherDrawn }: Pick<NodeSymbolLayout, "otherDrawn">,
			isTaken: (name: string) => boolean
		): Row<NodeSymbol>[] {
			const colors = symbolColorsRows(component, symbol.fillable)
			const isStroke = ({ category }: { category: string }) => category === "stroke"
			return [
				...nameRows(component, isTaken),
				...nodeLabelRows(component),
				...colors.filter(isStroke),
				lineWidthRow(component),
				nodeScaleRow(component),
				...options.rows(component, otherDrawn),
				...(hasBodyDiode ? [bodyDiodeRow(component, showsBodyDiode(component))] : []),
				...colors.filter((row) => !isStroke(row)),
				header("info", "Info"),
				{ type: "info", id: "", category: "info", label: "ID", value: shape },
			]
		},
	}
}

export type NodeSymbolKind = ReturnType<typeof createNodeSymbolKind>

const kinds = new Map<LibraryComponent, NodeSymbolKind>()

export function nodeSymbolKind(symbol: LibraryComponent): NodeSymbolKind {
	let kind = kinds.get(symbol)
	if (!kind) {
		kind = createNodeSymbolKind(symbol)
		kinds.set(symbol, kind)
	}
	return kind
}
