import type { SavedOptions } from "../save/legacyOptions.ts"
import { parseOption } from "../save/legacyOptions.ts"
import type { SavedComponent } from "../save/saveFile.ts"
import { type LibraryComponent, type LibraryOption, pinsOf } from "../ctikz/library.ts"
import { DiagnosticsCollector, type ImportResult } from "./diagnostics.ts"
import {
	type CtikzsetStatement,
	type DrawStatement,
	type NodeStatement,
	parseTikz,
	type TikzCoordinate,
	type TikzDocument,
	type TikzOption,
	type TikzOptionList,
	type TikzPathEdge,
	type TikzPathElement,
	type TikzPathEmbeddedNode,
	type TikzPathUnknown,
	type TikzStatement,
} from "./tikzParser.ts"
import {
	currentDefaults,
	placePath,
	voltageDefaults,
	voltageSetting,
	type VoltageOptions,
} from "../ctikz/annotations.ts"
import { symbolThickness, thicknessKey } from "../ctikz/classKeys.ts"
import { keptAsOption } from "../ctikz/keepLook.ts"
import { DEFAULT_LINE_WIDTH, documentOptions, drawNode } from "../ctikz/nodeDrawing.ts"
import { blockTextOfOption } from "../ctikz/blockTexts.ts"
import { hasClosedBraces } from "../ctikz/latexText.ts"
import { isPinText } from "../ctikz/pinLabels.ts"
import { isKnownDefault, OFF_KEYS, offValue, switchedOption, tikzOption } from "../ctikz/optionSwitches.ts"
import { splitOptions, toPt, UNIT_PT } from "../ctikz/optstore.ts"
import { PX } from "../ctikz/svg.ts"
import { DIRECTIONS } from "../model/directions.ts"
import { arrowTipChoices } from "../model/features/arrowTips.ts"
import { strokeStyles } from "../model/features/stroke.ts"
import { DEFAULT_FONT_SIZE, fontSizeEntries, fontSizeOf } from "../model/fontSizes.ts"
import { poleChoices } from "../model/features/poles.ts"
import { LIBRARY } from "../../generated/ctikz/library.ts"
import { OPTIONS } from "../../generated/ctikz/options.ts"
import type { OptionValue } from "../save/legacyOptions.ts"
import { SUSPICIOUS_NUMBER_HINT } from "./diagnostics.ts"
import { calculate } from "./calculation.ts"
import { expandMacros } from "./macroExpander.ts"
import { annotationOfName, componentOfName, type StyleFamily } from "./symbolNames.ts"
import {
	convertDimension,
	cssToHex,
	dashPatternRatios,
	labelText,
	parseDimension,
	splitTextColor,
	stripBraces,
	tikzColorToCss,
	unescapeTikzText,
} from "./tikzStyle.ts"

/**
 * Stage 6/7 - translate a parsed {@link TikzDocument} into Designer
 * {@link SavedComponent}s. The output plugs straight into `applyImportResult`.
 *
 * The translation is deliberately best-effort:
 *  • Anything we can't map lands in diagnostics (warning for "skipped", info for "approximated").
 *  • We never throw - a surprising construct is always better to flag and skip than to abort.
 *  • Diagnostics carry the original line/column so the Import Report modal can point at the
 *    offending source.
 *
 * The transformer isn't a full CircuiTikZ compiler. It's a pragmatic importer whose target is
 * CircuiTikZ output produced by Designer, and hand-written CircuiTikZ that stays within the set
 * of primitives Designer itself can produce. Things it understands:
 *
 *   • `\draw (a,b) to[R=1] (c,d);`             → a path symbol
 *   • `\draw (a,b) -- (c,d);` / `-|` / `|-`    → wires
 *   • `\draw (a,b) -- (c,d) -- (e,f);`         → a wire with several segments
 *   • `\node[nmos] (M1) at (x,y) {};`          → a node symbol
 *   • `\node (n1) at (x,y) {text};`            → a rectangle with text
 *   • Named references `(R1)` / `(R1.north)`   → resolved against earlier coordinates
 *   • `\coordinate (p) at (x,y);`              → adds a named point (no component)
 *   • `\ctikzset{...}` and picture options     → styles (european resistors, voltage dir, ...)
 *   • `scale` / `shift` / `rotate`, `scope`     → applied to coordinates (and shapes with `transform shape`)
 *   • `\newcommand` / `\def` macros            → expanded first (see macroExpander.ts)
 *   • `\node[shape=rectangle, draw, ...]`       → a rectangle or ellipse with its style
 *   • `(a) -- (b) -- (c) -- cycle`              → a polygon
 *   • chained `node[anchor=..] at (N1.west){$a$}` → the component's label (or a rectangle's text box)
 *
 * Code the Designer exported itself is read back exactly: every option its export writes (colours,
 * line styles, arrows, mirror / invert / length, label anchors and distances, ...) is the inverse of
 * that component's buildTikzCommand, so exporting the import again gives the same code.
 *
 * Things it doesn't handle (and why):
 *   • Arbitrary Bezier curves / `plot` / `arc`  - Designer has no equivalent primitive.
 *   • `pic` and the positioning library (`right=of A`).
 */
export function transformTikz(sourceText: string): ImportResult {
	// Expand \newcommand / \def macros first. Line numbers are preserved, so diagnostics (which
	// show the expanded line) still point at the right line of what the user pasted.
	const expansion = expandMacros(sourceText)
	const collector = new DiagnosticsCollector(expansion.text)
	if (expansion.used.length > 0) {
		collector.info(
			`Expanded ${expansion.used.length} macro${expansion.used.length === 1 ? "" : "s"}: ${expansion.used.map((m) => "\\" + m).join(", ")}.`,
			{ line: expansion.definitions[0]?.line ?? 1, column: 1, code: "macro-expanded" }
		)
	}
	for (const p of expansion.problems) {
		collector.warning(p.message, { line: p.line, column: p.column, code: "macro-problem" })
	}
	const doc = parseTikz(expansion.text, collector)
	const ctx = new TransformContext(collector)

	const components: SavedComponent[] = []
	// the open scopes, innermost last. Scopes without options are groups, as the app exports them
	const scopes: { isGroup: boolean; components: SavedComponent[] }[] = []
	const current = () => scopes.at(-1)?.components ?? components
	const closeScope = () => {
		const scope = scopes.pop()
		if (!scope) return
		if (scope.isGroup && scope.components.length > 1) {
			current().push({ type: "group", components: scope.components } as SavedComponent)
		} else {
			current().push(...scope.components)
		}
	}
	for (const stmt of doc.statements) {
		try {
			if (stmt.kind === "begin-scope") {
				scopes.push({ isGroup: !stmt.options?.entries.length, components: [] })
			}
			const produced = transformStatement(stmt, ctx)
			if (produced && produced.length > 0) current().push(...produced)
			if (stmt.kind === "end-scope") closeScope()
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err)
			collector.error("Internal error while converting a statement - skipping it.", {
				line: stmt.line,
				column: stmt.column,
				code: "transform-internal",
				suggestion: "Raw message: " + msg,
			})
		}
	}

	// keep the components of scopes without an \end{scope}
	while (scopes.length > 0) closeScope()

	// If we parsed something but produced nothing, and there are no errors yet, that's a notable
	// silent failure - surface it so the user isn't left staring at an empty canvas wondering why.
	if (components.length === 0 && doc.statements.length > 0 && !collector.hasErrors()) {
		collector.warning("The CircuiTikZ code parsed cleanly but didn't produce any components I could render.", {
			code: "transform-empty",
			suggestion:
				"Check that the file contains \\draw / \\node statements at the top level. Lines hidden inside a \\begin{tikzpicture} are fine - just make sure they use recognised components.",
		})
	}

	const hasErrors = collector.hasErrors()
	const defaults = ctx.globalDefaults()
	return {
		format: "tikz",
		success: components.length > 0 && !hasErrors ? true : components.length > 0,
		components,
		diagnostics: collector.all(),
		sourceText,
		// only set when the source chose any
		...(defaults ? { defaults } : {}),
	}
}

// ===================================================================================== //
// Transform context: symbol lookup, named-point table, diagnostics
// ===================================================================================== //

class TransformContext {
	/**
	 * Index from tikzName (both the canonical version and the dash-separated variant seen in
	 * CircuiTikZ) to the component of the library.
	 */
	private readonly symbolsByTikzName: Map<string, LibraryComponent> = new Map()
	/** Resolved named points (`\coordinate (p) at (0,0)` or `\node (M1) at (...)`). */
	private readonly namedPoints: Map<string, { x: number; y: number }> = new Map()
	/** Anchors of named nodes, relative to the node's position. */
	private readonly namedAnchors: Map<string, { position: Point; anchors: Anchors }> = new Map()

	public readonly collector: DiagnosticsCollector

	constructor(collector: DiagnosticsCollector) {
		this.collector = collector
		for (const s of LIBRARY) {
			this.symbolsByTikzName.set(s.id, s)
			// Some CircuiTikZ authors write "american-resistor" for "american resistor" when
			// dashes are stripped from spaces - accept both.
			this.symbolsByTikzName.set(s.id.replace(/\s+/g, "-"), s)
			// Lowercase variant so case-insensitive lookup works for all symbols.
			this.symbolsByTikzName.set(s.id.toLowerCase(), s)
		}
	}

	findSymbol(name: string): LibraryComponent | undefined {
		// `l`, `v` and `i` are the label, the voltage and the current of a component
		if (/^[lvi]$/.test(name)) return undefined
		// CircuiTikZ's names first: they only differ by upper and lower case, e.g. `vC` and `VC`, or `VCo` and `vco`
		const id = componentOfName(name, this.stylePrefs) ?? componentOfName(name.replace(/-/g, " "), this.stylePrefs)
		return this.symbolsByTikzName.get(id) ?? this.symbolsByTikzName.get(name.toLowerCase())
	}

	rememberPoint(name: string, point: { x: number; y: number }): void {
		this.namedPoints.set(name, point)
		// the ones of an earlier node with this name
		this.namedAnchors.delete(name)
	}

	lookupPoint(name: string): { x: number; y: number } | undefined {
		return this.namedPoints.get(name)
	}

	/** Remember the anchors of a named node at `position`. */
	rememberAnchors(name: string, position: Point, anchors: Anchors): void {
		this.namedAnchors.set(name, { position, anchors })
	}

	/** Where lines from or to a named node end, as a function of the point on their other side. Undefined for a point. */
	borderOf(name: string): Border | undefined {
		const node = this.namedAnchors.get(name)
		const center = this.namedPoints.get(name)
		if (!node || !center) return undefined
		return (toward) => {
			const direction = { x: toward.x - center.x, y: toward.y - center.y }
			if (Math.hypot(direction.x, direction.y) < 1e-6) return center
			const offset = node.anchors.border(direction)
			return { x: node.position.x + offset.x, y: node.position.y + offset.y }
		}
	}

	// ------------- Transformations (scale, shift, rotate, x/y units) ---------------------- //

	/**
	 * Current coordinate transformation, innermost last. Each entry maps TikZ canvas coordinates
	 * (px, y up) to the picture's: environment options, then each enclosing scope, then the
	 * statement's own options. `transformShape` says whether symbols are scaled/rotated too.
	 */
	private readonly transformStack: { m: Affine; transformShape: boolean }[] = [{ m: IDENTITY, transformShape: false }]

	/**
	 * Push the transformations in `entries` (applied left to right, as TikZ does). Returns the
	 * option keys it used so callers can keep them out of "not imported" reports. Always pair
	 * with {@link popTransform}.
	 */
	pushTransform(
		entries: TikzOption[] | undefined,
		where: { line: number; column: number },
		opts: { rotate: boolean; scale: boolean } = { rotate: true, scale: true }
	): Set<string> {
		const top = this.transformStack[this.transformStack.length - 1]
		let m = top.m
		let transformShape = top.transformShape
		const used = new Set<string>()
		for (const e of entries ?? []) {
			const key = e.key.trim()
			const value = e.value?.trim()
			let t: Affine | undefined
			if (key === "transform shape") {
				transformShape = true
				used.add(key)
				continue
			}
			if (key === "transform canvas") {
				this.collector.info("'transform canvas' isn't supported - its transformations were ignored.", {
					...where,
					code: "transform-canvas",
				})
				used.add(key)
				continue
			}
			if (!value) continue
			if (opts.scale && (key === "scale" || key === "xscale" || key === "yscale")) {
				const s = this.readNumber(e)
				if (s === undefined) continue
				t =
					key === "scale" ? scaleAffine(s, s)
					: key === "xscale" ? scaleAffine(s, 1)
					: scaleAffine(1, s)
			} else if (opts.scale && (key === "x" || key === "y")) {
				// `x=5mm` sets the length of the x unit vector (the default is 1cm).
				const px = dimensionToPx(value, "cm")
				if (px === undefined) continue
				const s = px / CM_TO_PX
				t = key === "x" ? scaleAffine(s, 1) : scaleAffine(1, s)
			} else if (key === "xshift" || key === "yshift") {
				const px = dimensionToPx(value, "pt")
				if (px === undefined) continue
				t = key === "xshift" ? translateAffine(px, 0) : translateAffine(0, px)
			} else if (key === "shift") {
				const v = parseShiftVector(value)
				if (!v) {
					this.collector.info(`Couldn't read shift=${value} - only shift={(x,y)} is supported here.`, {
						...where,
						code: "transform-shift",
					})
					used.add(key)
					continue
				}
				t = translateAffine(v.x, v.y)
			} else if (opts.rotate && key === "rotate") {
				const deg = this.readNumber(e)
				if (deg === undefined) continue
				t = rotateAffine(deg)
			} else {
				continue
			}
			m = composeAffine(m, t)
			used.add(key)
		}
		this.transformStack.push({ m, transformShape })
		return used
	}

	/** The options with a warning about their number: the ones of a scope are read again for each path in it */
	private readonly warnedNumbers = new WeakSet<TikzOption>()

	/**
	 * The number of an option, or undefined. LaTeX stops with an error if something that isn't a calculation follows it (`9x0`),
	 * so there is a warning that the number might be wrong.
	 */
	readNumber(e: TikzOption): number | undefined {
		const text = stripBraces(e.value ?? "")
		// pgf ignores the unit pt
		const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(?:pt$)?/i.exec(text)
		if (match?.[0].length !== text.length) {
			const result = calculate(text)
			if (result) return result.value
			if (!match) return undefined
			this.warnAboutNumber(e, `used ${Number(match[1])}`)
		}
		return Number(match[1])
	}

	/** @param consequence what the import did instead, e.g. "used 9" */
	warnAboutNumber(e: TikzOption, consequence: string): void {
		if (this.warnedNumbers.has(e)) return
		this.warnedNumbers.add(e)
		this.collector.warning(
			`The number in "${e.key.trim()}=${e.value?.trim()}" might not be correct - ${consequence}.`,
			{
				line: e.line,
				column: e.column,
				code: "suspicious-number",
				suggestion: SUSPICIOUS_NUMBER_HINT,
			}
		)
	}

	/**
	 * Warns if the drawing can't read the number of a CircuiTikZ key: `multipoles/dipchip/width=2x`
	 *
	 * @returns whether it could be read
	 */
	checkKnownNumber(e: TikzOption, consequence: string): boolean {
		const [key, value] = parseKnownOption(e.key, e.value) ?? []
		// the table has the thickness of a class as a text
		const kind =
			/^[^/]+\/thickness$/.test(key) ?
				(OPTIONS.params[key] ?? "").replace("string", "number")
			:	OPTIONS.params[key]
		if (typeof value !== "string" || (kind !== "number" && kind !== "length")) return true
		if (kind === "length" && LENGTH.test(value)) return true
		this.warnAboutNumber(e, consequence)
		return false
	}

	popTransform(): void {
		if (this.transformStack.length > 1) this.transformStack.pop()
	}

	/** The style that the picture and each enclosing scope pass on, innermost last */
	private readonly styleStack: TikzOption[][] = [[]]

	/** Push the style of a picture or scope. Returns the keys it used. Always pair with {@link popStyle}. */
	pushStyle(entries: TikzOption[] | undefined): Set<string> {
		const own = (entries ?? []).filter((e) => styleGroup(e))
		this.styleStack.push([...notOverridden(this.styleStack.at(-1), own), ...own])
		return new Set(own.map((e) => e.key))
	}

	popStyle(): void {
		if (this.styleStack.length > 1) this.styleStack.pop()
	}

	/**
	 * The options of a path or node after the ones it inherits. An inherited fill colour alone doesn't fill anything.
	 *
	 * @param filled whether it is filled in the current colour (`\fill`, or `fill` without a colour)
	 */
	withInheritedStyle(own: TikzOption[], filled = false): TikzOption[] {
		const inherited = notOverridden(this.styleStack.at(-1), own).filter(
			(e) => filled || !styleGroup(e).startsWith("fill")
		)
		return [...inherited, ...own]
	}

	/** Map a TikZ canvas point (px, y up) through the current transformation into Designer px (y down). */
	toDesigner(x: number, yUp: number): { x: number; y: number } {
		const p = applyAffine(this.currentTransform(), x, yUp)
		// `+ 0` turns -0 into 0, so a point exported as (1, -0) comes back exactly as it was.
		return { x: p.x + 0, y: -p.y + 0 }
	}

	/** Like {@link toDesigner} for a displacement (`++(1,0)`): no translation. */
	vectorToDesigner(dx: number, dyUp: number): { x: number; y: number } {
		const m = this.currentTransform()
		return { x: m.a * dx + m.c * dyUp, y: -(m.b * dx + m.d * dyUp) }
	}

	/** Uniform scale and rotation (TikZ degrees) that `transform shape` passes on to symbols. */
	shapeTransform(): { scale: number; rotation: number } {
		const top = this.transformStack[this.transformStack.length - 1]
		if (!top.transformShape) return { scale: 1, rotation: 0 }
		const m = top.m
		return { scale: Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)), rotation: (Math.atan2(m.b, m.a) * 180) / Math.PI }
	}

	private currentTransform(): Affine {
		return this.transformStack[this.transformStack.length - 1].m
	}

	// ------------- Global CircuiTikZ style settings ---------------------------------------- //

	/** Symbol style chosen with \ctikzset or environment options, e.g. european resistors. */
	private readonly stylePrefs: Partial<Record<StyleFamily, string>> = {}
	/** Global defaults of the source that the Designer has (voltage style, direction convention, label alignment) */
	private readonly defaults: Record<string, OptionValue> = {}

	/**
	 * Apply one global setting (`european`, `resistor=american`, `voltage dir=RP`, ...). Returns a
	 * short description of what it changed, or undefined when it isn't a setting I know.
	 */
	applyGlobalOption(key: string, value: string | undefined): string | undefined {
		const k = key.trim().toLowerCase()
		const v = value?.trim().toLowerCase()
		const style = (family: StyleFamily, s: string) => {
			this.stylePrefs[family] = s
			return `${s} ${family}s`
		}
		// Presets set several families at once, as CircuiTikZ's own styles do.
		if (!v && k === "cute") {
			style("resistor", "american")
			style("inductor", "cute")
			style("voltage source", "european")
			style("current source", "european")
			style("logic port", "american")
			this.defaults["voltage"] = "european"
			return "cute style (inductors, american resistors and logic ports, european sources and voltages)"
		}
		if (!v && (k === "american" || k === "european")) {
			style("resistor", k)
			style("inductor", k)
			style("voltage source", k)
			style("current source", k)
			style("logic port", k)
			style("surge arrester", k)
			this.defaults["voltage"] = k
			return `${k} style (resistors, inductors, sources, voltages, logic ports)`
		}
		// `american ports`, `european ports`, `ieee ports`, and `americanports` as a package option
		const ports = !v ? /^(american|european|ieee)\s*ports?$/.exec(k) : null
		if (ports) return style("logic port", ports[1] === "ieee" ? "ieeestd" : ports[1])
		if ((k === "logic ports" || k === "logic ports/style") && v) {
			if (v === "ieee" || v === "ieeestd") return style("logic port", "ieeestd")
			return v === "american" || v === "european" ? style("logic port", v) : undefined
		}
		// `american resistors`, `cute inductors`, `full diodes`, `european voltages`, ..., and the package options without
		// the space, also without the last "s"
		const plural =
			!v ?
				/^(american|european|cute|full|empty|stroke|straight|raised)\s*(resistor|inductor|diode|voltage|current)s?$/.exec(
					k
				)
			:	null
		if (plural) {
			const [, s, what] = plural
			if (what === "resistor" && (s === "american" || s === "european")) return style("resistor", s)
			if (what === "inductor" && (s === "american" || s === "european" || s === "cute"))
				return style("inductor", s)
			if (what === "diode" && (s === "full" || s === "empty" || s === "stroke")) return style("diode", s)
			if (what === "voltage") {
				// as in CircuiTikZ, only the american and the raised voltages come with american sources
				if (s === "american" || s === "raised") style("voltage source", "american")
				if (s === "european" || s === "straight") style("voltage source", "european")
				if (s === "american" || s === "european" || s === "straight" || s === "raised") {
					this.defaults["voltage"] = s
					return `${s} voltages`
				}
			}
			if (what === "current" && (s === "american" || s === "european")) return style("current source", s)
			return undefined
		}
		// the package options for the directions of voltages
		const directions: Record<string, string> = {
			oldvoltagedirection: "old",
			nooldvoltagedirection: "noold",
			rpvoltages: "RP",
			efvoltages: "EF",
		}
		if (!v && Object.hasOwn(directions, k)) {
			this.defaults["voltage dir"] = directions[k]
			return `voltage dir=${directions[k]}`
		}
		if (!v) return undefined
		const family = (
			{
				"resistor": "resistor",
				"resistors/style": "resistor",
				"inductor": "inductor",
				"inductors/style": "inductor",
				"diode": "diode",
				"diodes/style": "diode",
				"gas filled surge arrester choice": "surge arrester",
			} as Record<string, StyleFamily>
		)[k]
		if (family) {
			const allowed: Record<StyleFamily, string[]> = {
				"resistor": ["american", "european"],
				"inductor": ["american", "european", "cute"],
				"diode": ["full", "empty", "stroke"],
				"voltage source": ["american", "european"],
				"current source": ["american", "european"],
				"logic port": ["american", "european", "ieeestd"],
				"surge arrester": ["american", "european"],
			}
			return allowed[family].includes(v) ? style(family, v) : undefined
		}
		if (k === "voltage dir" || k === "voltage/dir") {
			const conv = ({ old: "old", noold: "noold", nold: "noold", rp: "RP", ef: "EF" } as Record<string, string>)[
				v
			]
			if (!conv) return undefined
			this.defaults["voltage dir"] = conv
			return `voltage dir=${conv}`
		}
		if (k === "label/align") {
			if (v !== "smart" && v !== "rotate" && v !== "straight") return undefined
			this.defaults["label/align"] = v
			return `label/align=${v}`
		}
		if (k === "voltage" || k === "voltages") {
			if (v !== "american" && v !== "european" && v !== "straight" && v !== "raised") return undefined
			style("voltage source", v === "american" || v === "raised" ? "american" : "european")
			this.defaults["voltage"] = v
			return `${v} voltages`
		}
		if (k === "current" || k === "currents") {
			if (v !== "american" && v !== "european") return undefined
			return style("current source", v)
		}
		return undefined
	}

	/**
	 * Any other `\ctikzset` key the drawing knows (`resistors/scale=1.2`, `bodydiode`, `nobodydiode`): it becomes a
	 * global default of the source, which the components then keep (keepLook.ts). Returns a description, or undefined.
	 */
	applyKnownDefault(rawKey: string, rawValue: string | undefined): string | undefined {
		const parsed = parseKnownOption(rawKey, rawValue)
		if (!parsed) {
			return undefined
		}
		this.defaults[parsed[0]] = parsed[1]
		return "written into the components that use it"
	}

	/**
	 * Remember what a path component with a name defines: `to[R, name=A]` has the node (A) with its anchors, and the
	 * coordinates (Astart) and (Aend).
	 */
	rememberPathComponent(entries: TikzOption[], start: Point, end: Point): void {
		const name = entries.findLast((e) => /^(name|n)$/.test(e.key.trim()) && e.value)?.value.trim()
		if (!name) return
		this.rememberPoint(name + "start", start)
		this.rememberPoint(name + "end", end)
		// the only point of `short` and `open`
		const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
		this.rememberPoint(name, middle)

		const anchors = this.pathAnchors(entries, start, end)
		if (anchors) this.rememberAnchors(name, start, anchors)
	}

	/** The anchors of the symbol in `to[…]` between two points, relative to the first one */
	private pathAnchors(entries: TikzOption[], start: Point, end: Point): Anchors | undefined {
		const hit = findSymbolInOptions(entries, this, false)
		if (!hit) return undefined
		const { drawn } = symbolOptionsFromEntries(hit.symbol, entries, new Set(), hit.matchedKey)
		const { size, mirror, invert } = pathPlacementFromOptions(entries, new Set())
		const placed = this.withDefaults(() =>
			placePath(
				hit.symbol.id,
				drawn.map((option) => option.name),
				{ x: (end.x - start.x) / PX, y: (start.y - end.y) / PX },
				{ mirror, invert, scale: size, voltageConvention: String(this.defaults["voltage dir"] ?? "noold") }
			)
		)
		if (!placed) return undefined
		const get = (anchor: string): Point | undefined => {
			try {
				const { x, y } = placed.laterAnchor(anchor)
				return Number.isFinite(x + y) ? { x: x * PX, y: -y * PX } : undefined
			} catch {
				return undefined
			}
		}
		return {
			get,
			keys: () => [...pinsOf(hit.symbol, namesOf(drawn)), "left", "right", ...COMPASS_ANCHORS, "center"],
			border: symbolBorder(get, angleOf({ x: end.x - start.x, y: end.y - start.y })),
		}
	}

	/** Where the line behind the symbol in `to[…]` starts: CircuiTikZ puts the nodes before the end point on it */
	lastLeadStart(entries: TikzOption[], start: Point, end: Point): Point {
		if (entries.some((e) => e.key.trim() === "short")) {
			return pointBetween(start, end, 0.5)
		}
		const anchors = this.pathAnchors(entries, start, end)
		const distanceToEnd = (p: Point) => Math.hypot(end.x - p.x, end.y - p.y)
		// `invert` swaps them
		const edges = ["left", "right"]
			.map((name) => anchors?.get(name))
			.filter((p) => p)
			.map((p) => ({ x: start.x + p.x, y: start.y + p.y }))
			.sort((a, b) => distanceToEnd(a) - distanceToEnd(b))
		return edges[0] ?? start
	}

	/** The thickness of a symbol which sets none itself, with the `\ctikzset` keys so far */
	symbolThickness(type: "node" | "path", id: string): number {
		return this.withDefaults(() => symbolThickness(type, id))
	}

	/** Runs `action` as if the `\ctikzset` keys so far were the global defaults of the app */
	private withDefaults<T>(action: () => T): T {
		const { defaults } = documentOptions
		documentOptions.defaults = Object.entries(this.defaults)
			.map(([key, value]) => tikzOption(key, value, false))
			.join(", ")
		try {
			return action()
		} finally {
			documentOptions.defaults = defaults
		}
	}

	/** Whether the current of a component has its label below if the key doesn't say it (`i=`, not `i_=` or `i^=`) */
	currentIsBelow(save: any): boolean {
		const { id, points, mirror = false, invert = false, voltage } = save
		const to = { x: points[1].x - points[0].x, y: points[0].y - points[1].y }
		const voltageConvention = String(this.defaults["voltage dir"] ?? "noold")
		const path = placePath(id, [], to, { mirror, invert, scale: 1, voltageConvention })
		if (!path) return false
		const options = { position: voltage?.pos ?? "", direction: voltage?.dir ?? "" } as VoltageOptions
		return currentDefaults(path, voltage !== undefined && voltageDefaults(path, options).backward).below
	}

	/** The option for the port style of the source, for inline gates: the Designer draws them with european ports. */
	portStyleOption(symbol: LibraryComponent): string | undefined {
		const style = this.stylePrefs["logic port"]
		const option = style && style !== "european" ? `${style === "ieeestd" ? "ieee" : style} ports` : undefined
		return symbol.choices.some((choice) => choice.options.some(({ name }) => name === option)) ? option : undefined
	}

	/** The global defaults of the source, or undefined when it set none */
	globalDefaults(): Record<string, OptionValue> | undefined {
		return Object.keys(this.defaults).length > 0 ? { ...this.defaults } : undefined
	}

	/**
	 * Resolve `(name)` or `(name.anchor)`. Unknown anchors fall back to the node's position with a
	 * warning, so the path still imports and the user sees why it may be off.
	 */
	resolveReference(
		name: string,
		anchor: string | undefined,
		where: { line: number; column: number }
	): { x: number; y: number } | undefined {
		const base = this.namedPoints.get(name)
		if (!base) return undefined
		if (!anchor) return base
		const node = this.namedAnchors.get(name)
		// A plain \coordinate is a point: in TikZ all of its anchors (east, north, ...) coincide.
		if (!node) return base
		const offset = findAnchor(node.anchors, anchor)
		if (offset) return { x: node.position.x + offset.x, y: node.position.y + offset.y }
		const known = knownAnchors(node.anchors)
		this.collector.warning(
			`'${name}' has no anchor '${anchor}' that I know - using the position of '${name}' instead.`,
			{
				line: where.line,
				column: where.column,
				code: "transform-unknown-anchor",
				suggestion: `Anchors I know for '${name}': ${known}.`,
			}
		)
		return base
	}
}

interface Point {
	x: number
	y: number
}

type Border = (toward: Point) => Point

/** Rotate an offset by a TikZ angle (counter-clockwise) in the Designer's y-down pixel frame. */
function rotateYDown(dx: number, dy: number, rotationDeg: number): [number, number] {
	if (!rotationDeg) return [dx, dy]
	const a = (rotationDeg * Math.PI) / 180
	const cos = Math.cos(a)
	const sin = Math.sin(a)
	return [dx * cos + dy * sin, -dx * sin + dy * cos]
}

/** TikZ compass anchors for a box given its left/right/top/bottom offsets (y down). */
function compassOffsets(l: number, r: number, t: number, b: number): Record<string, [number, number]> {
	const cx = (l + r) / 2
	const cy = (t + b) / 2
	return {
		"north": [cx, t],
		"south": [cx, b],
		"east": [r, cy],
		"west": [l, cy],
		"north east": [r, t],
		"north west": [l, t],
		"south east": [r, b],
		"south west": [l, b],
	}
}

/** The anchors of a node relative to its position (Designer px, y down). */
interface Anchors {
	get(name: string): Point | undefined
	/** The usual ones, for messages and to find another spelling. There can be more. */
	keys(): Iterable<string>
	/** Where a line in this direction leaves the node. Shapes without a border have it in the center. */
	border(direction: Point): Point
}

/** A direction (y down) as an angle of TikZ */
const angleOf = ({ x, y }: Point): number => (Math.atan2(-y, x) * 180) / Math.PI

/** The border of a symbol from its anchors with an angle, which are turned (and mirrored) with it */
function symbolBorder(get: Anchors["get"], rotation: number): Anchors["border"] {
	return (direction) => {
		const center = get("center") ?? { x: 0, y: 0 }
		const angle = angleOf(direction) - rotation
		for (const candidate of [angle, -angle, 180 - angle, 180 + angle]) {
			const point = get(candidate.toFixed(6))
			if (!point) continue
			const [x, y] = [point.x - center.x, point.y - center.y]
			const distance = Math.hypot(x, y)
			if (distance < 1e-6) return center
			const length = Math.hypot(direction.x, direction.y)
			if ((x * direction.x + y * direction.y) / (distance * length) > 0.999) return point
		}
		return center
	}
}

/** Exact name first, then ignoring case and spacing ("pin 15" / "pin15"). */
function findAnchor(anchors: Anchors, name: string): Point | undefined {
	const squash = (k: string) => k.replace(/\s+/g, "").toLowerCase()
	const exact = anchors.get(name.trim())
	if (exact) return exact
	const key = [...anchors.keys()].find((k) => squash(k) === squash(name))
	// A one-input gate's `in` is its `in 1` pin.
	return anchors.get(key ?? (name.trim() === "in" ? "in 1" : name))
}

function knownAnchors(anchors: Anchors): string {
	return [...anchors.keys()]
		.filter((k) => k !== "center")
		.slice(0, 16)
		.join(", ")
}

const COMPASS_ANCHORS = Object.keys(compassOffsets(0, 0, 0, 0))

/**
 * All anchors CircuiTikZ has for a node symbol with these options, rotated by `rotation` (TikZ sense) and scaled.
 * They are the same points as the pins of the placed component, since both come from the generated drawing.
 */
function symbolAnchors(
	symbol: LibraryComponent,
	options: LibraryOption[],
	{ rotation, scale }: { rotation: number; scale: Point }
): Anchors {
	const orientation = { rotation, scaleX: scale.x, scaleY: scale.y }
	const names = options.map((option) => option.name)
	const drawing = drawNode(symbol.id, names, null, orientation) ?? drawNode(symbol.id, [], null, orientation)
	const get = (name: string): Point | undefined => {
		const point = drawing?.anchor(name)
		// shapes without a border, e.g. transistors, have all angles in the center
		if (!point) return drawing && /^[-+]?[\d.]+$/.test(name) ? { x: 0, y: 0 } : undefined
		// already scaled, but not yet mirrored and rotated
		const [x, y] = rotateYDown(point.x * Math.sign(scale.x), point.y * Math.sign(scale.y), rotation)
		return { x, y }
	}
	return {
		get,
		keys: () => [...pinsOf(symbol, namesOf(options), drawing?.params), ...COMPASS_ANCHORS, "center"],
		border: symbolBorder(get, rotation),
	}
}

/**
 * The anchors of a rectangle or an ellipse around the origin (y down), turned by `rotation`.
 *
 * @param borderSize where lines end, if it isn't the size of the box
 */
function shapeAnchors(size: Point, rotation = 0, isRound = false, borderSize = size): Anchors {
	const [a, b] = [size.x / 2, size.y / 2]
	const compass = compassOffsets(-a, a, -b, b)
	const turned = (x: number, y: number): Point => {
		const [turnedX, turnedY] = rotateYDown(x, y, rotation)
		return { x: turnedX, y: turnedY }
	}
	const borderAt = (x: number, y: number, size: Point): Point => {
		const [u, v] = [(2 * x) / size.x, (2 * y) / size.y]
		const distance = isRound ? Math.hypot(u, v) : Math.max(Math.abs(u), Math.abs(v))
		return distance > 0 ? turned(x / distance, y / distance) : { x: 0, y: 0 }
	}
	return {
		get(name) {
			if (name === "center") return { x: 0, y: 0 }
			if (/^[-+]?[\d.]+$/.test(name)) {
				const angle = (Number(name) * Math.PI) / 180
				return borderAt(Math.cos(angle), -Math.sin(angle), size)
			}
			if (!Object.hasOwn(compass, name)) return undefined
			const [x, y] = compass[name]
			// the corners of an ellipse are on it
			const factor = isRound && x !== 0 && y !== 0 ? Math.SQRT1_2 : 1
			return turned(x * factor, y * factor)
		},
		keys: () => [...COMPASS_ANCHORS, "center"],
		border: ({ x, y }) => borderAt(...rotateYDown(x, y, -rotation), borderSize),
	}
}

// ------------- Node placement (`right`, `above left=2mm`, `anchor=west`) ----------------- //

/** TikZ placement keys and the anchor each one puts on the node's position. */
const PLACEMENT_ANCHORS: Record<string, string> = {
	"right": "west",
	"left": "east",
	"above": "south",
	"below": "north",
	"above right": "south west",
	"above left": "south east",
	"below right": "north west",
	"below left": "north east",
}
/** Direction (x right, y down) each placement key shifts the node when it has a distance. */
const PLACEMENT_DIRECTIONS: Record<string, [number, number]> = {
	"right": [1, 0],
	"left": [-1, 0],
	"above": [0, -1],
	"below": [0, 1],
	"above right": [1, -1],
	"above left": [-1, -1],
	"below right": [1, 1],
	"below left": [-1, 1],
}

interface Placement {
	anchor?: string
	/** Extra shift in Designer px (y down) from `right=2mm`, `xshift=..`, `yshift=..`. */
	shift: { x: number; y: number }
	/** Option keys used, so they don't show up as "not imported". */
	keys: Set<string>
}

/** Read `anchor=`, the placement keys and node-level shifts from a node's options. */
function placementFromOptions(
	entries: TikzOption[] | undefined,
	ctx: TransformContext | undefined,
	where: { line: number; column: number }
): Placement {
	const placement: Placement = { shift: { x: 0, y: 0 }, keys: new Set() }
	for (const e of entries ?? []) {
		const key = e.key.trim().toLowerCase()
		const value = e.value?.trim()
		if (key === "anchor" && value) {
			placement.anchor = value
			placement.keys.add(e.key)
		} else if (key in PLACEMENT_ANCHORS) {
			placement.keys.add(e.key)
			if (value && /\bof\b/.test(value)) {
				ctx?.collector.info(
					`'${e.key}=${value}' needs the positioning library, which the importer doesn't support - placed the node at its own position instead.`,
					{ ...where, code: "transform-positioning" }
				)
				continue
			}
			placement.anchor = PLACEMENT_ANCHORS[key]
			if (value) {
				const d = dimensionToPx(value, "pt")
				if (d !== undefined) {
					const [dx, dy] = PLACEMENT_DIRECTIONS[key]
					placement.shift.x += dx * d
					placement.shift.y += dy * d
				}
			}
		} else if ((key === "xshift" || key === "yshift") && value) {
			const d = dimensionToPx(value, "pt")
			if (d === undefined) continue
			if (key === "xshift") placement.shift.x += d
			else placement.shift.y -= d
			placement.keys.add(e.key)
		} else if (key === "shift" && value) {
			const v = parseShiftVector(value)
			if (!v) continue
			placement.shift.x += v.x
			placement.shift.y -= v.y
			placement.keys.add(e.key)
		}
	}
	return placement
}

/**
 * Where a node's centre goes so that its `anchor` lands on `point`. Unknown anchors keep the node
 * centred, with a warning that lists the anchors it does have.
 */
function placeNode(
	point: { x: number; y: number },
	placement: Placement,
	anchors: Anchors,
	ctx: TransformContext,
	where: { line: number; column: number }
): { x: number; y: number } {
	const target = { x: point.x + placement.shift.x, y: point.y + placement.shift.y }
	if (!placement.anchor) return target
	const offset = findAnchor(anchors, placement.anchor) ?? findAnchor(anchors, normaliseAnchor(placement.anchor))
	if (!offset) {
		const known = knownAnchors(anchors)
		ctx.collector.warning(`This node has no anchor '${placement.anchor}' - centred it on its position instead.`, {
			...where,
			code: "transform-unknown-anchor",
			suggestion: `Anchors it has: ${known}.`,
		})
		return target
	}
	return { x: target.x - offset.x, y: target.y - offset.y }
}

/** `base`/`mid` anchors sit on the text line; a box has none, so use the nearest compass anchor. */
function normaliseAnchor(anchor: string): string {
	const a = anchor.trim().toLowerCase().replace(/\s+/g, " ")
	const map: Record<string, string> = {
		"base": "south",
		"base west": "south west",
		"base east": "south east",
		"mid": "center",
		"mid west": "west",
		"mid east": "east",
		"centre": "center",
	}
	return map[a] ?? anchor.trim()
}

// ------------- Affine maths for scale / shift / rotate ------------------------------------ //

/** x' = a·x + c·y + e, y' = b·x + d·y + f, in px with y up (TikZ's orientation). */
interface Affine {
	a: number
	b: number
	c: number
	d: number
	e: number
	f: number
}

const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

function scaleAffine(sx: number, sy: number): Affine {
	return { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 }
}

function translateAffine(tx: number, ty: number): Affine {
	return { a: 1, b: 0, c: 0, d: 1, e: tx, f: ty }
}

function rotateAffine(deg: number): Affine {
	const r = (deg * Math.PI) / 180
	return { a: Math.cos(r), b: Math.sin(r), c: -Math.sin(r), d: Math.cos(r), e: 0, f: 0 }
}

/** `outer ∘ inner`: apply `inner` first. TikZ adds each new transformation on the inside. */
function composeAffine(outer: Affine, inner: Affine): Affine {
	return {
		a: outer.a * inner.a + outer.c * inner.b,
		b: outer.b * inner.a + outer.d * inner.b,
		c: outer.a * inner.c + outer.c * inner.d,
		d: outer.b * inner.c + outer.d * inner.d,
		e: outer.a * inner.e + outer.c * inner.f + outer.e,
		f: outer.b * inner.e + outer.d * inner.f + outer.f,
	}
}

function applyAffine(m: Affine, x: number, y: number): { x: number; y: number } {
	return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }
}

/** A TeX dimension such as `2mm`, `-1.5cm`, `3pt`, or a bare number in `defaultUnit`, as px. */
function dimensionToPx(value: string, defaultUnit: string): number | undefined {
	const m = /^\s*\{?\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*(cm|mm|in|pt|em|ex|px)?\s*\}?\s*$/.exec(value)
	if (!m) {
		const result = calculate(stripBraces(value))
		return result && toPixels(result.value, result.unit ?? defaultUnit)
	}
	return toPixels(parseFloat(m[1]), m[2] ?? defaultUnit)
}

/** `{(1,2)}`, `(1cm,-3mm)` → px, y up. Bare numbers are centimetres, as in a TikZ coordinate. */
function parseShiftVector(value: string): { x: number; y: number } | undefined {
	const m = /^\s*\{?\s*\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)\s*\}?\s*$/.exec(value)
	if (!m) return undefined
	const x = dimensionToPx(m[1], "cm")
	const y = dimensionToPx(m[2], "cm")
	return x === undefined || y === undefined ? undefined : { x, y }
}

// ------------- Wire end markers (poles) ------------------------------------------------ //

/** CircuiTikZ pole shorthands, as in `to[R, *-o]`. Keys match a path symbol's poleChoices. */
const POLE_SHORTHANDS: Record<string, string> = {
	"*": "circ",
	"o": "ocirc",
	"d": "diamondpole",
	"od": "odiamondpole",
	"s": "squarepole",
	"os": "osquarepole",
}
const POLE_KEY = /^(\*|o|d|od|s|os)?-(\*|o|d|od|s|os)?$/

/** Find a pole option (`*-o`, `-*`, `o-`, ...) among a to[...] clause's options. */
function polesFromOptions(
	entries: TikzOption[] | undefined,
	ctx: TransformContext
): { start?: string; end?: string; key: string } | undefined {
	for (const e of entries ?? []) {
		// `bipole nodes={circ}{osquarepole}` - the long form for poles without a shorthand.
		if (e.key.trim() === "bipole nodes" && e.value) {
			const group = String.raw`\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*`
			const m = new RegExp(`^${group}${group}$`).exec(e.value)
			if (!m) continue
			const pole = (text: string) => {
				const [name, ...options] = splitOptions(text).map(([key, value]) =>
					value === undefined ? key : `${key}=${value}`
				)
				const isKnown = !name || poleChoices.some(({ key }) => key === name)
				const unknown = isKnown ? options.join(", ") : name
				if (unknown) {
					ctx.collector.info(`'${unknown}' of a pole in "bipole nodes" was not imported.`, {
						line: e.line,
						column: e.column,
						code: "unsupported-option",
						suggestion: `The Designer has the poles ${poleChoices.map(({ key }) => key).join(", ")}, in black and white.`,
					})
				}
				return isKnown && name && name !== "none" ? name : undefined
			}
			return { start: pole(m[1]), end: pole(m[2]), key: e.key }
		}
		if (e.value) continue
		const m = POLE_KEY.exec(e.key.trim())
		if (!m || (!m[1] && !m[2])) continue
		return {
			start: m[1] ? POLE_SHORTHANDS[m[1]] : undefined,
			end: m[2] ? POLE_SHORTHANDS[m[2]] : undefined,
			key: e.key,
		}
	}
	return undefined
}

// ===================================================================================== //
// Statement dispatch
// ===================================================================================== //

function transformStatement(stmt: TikzStatement, ctx: TransformContext): SavedComponent[] | null {
	switch (stmt.kind) {
		case "draw": {
			// \draw[scale=2, shift={(1,0)}] transforms the path's own coordinates.
			const used = ctx.pushTransform(stmt.options?.entries, stmt)
			try {
				return transformDraw(stmt, ctx, used)
			} finally {
				ctx.popTransform()
			}
		}
		case "node":
			return transformNode(stmt, ctx)
		// \begin{circuitikz}[scale=2, european] and \begin{scope}[shift={(3,0)}]: their
		// transformations apply to everything up to the matching \end, and the picture's style
		// options (european, american voltages, ...) apply globally.
		case "begin-tikzpicture": {
			const used = ctx.pushTransform(stmt.options?.entries, stmt)
			const applied: string[] = []
			for (const opt of stmt.options?.entries ?? []) {
				if (used.has(opt.key)) continue
				const done = ctx.applyGlobalOption(opt.key, opt.value)
				if (done) applied.push(done)
			}
			ctx.pushStyle(stmt.options?.entries)
			if (applied.length > 0) {
				ctx.collector.info(`Applied the picture's style options: ${applied.join(", ")}.`, {
					line: stmt.line,
					column: stmt.column,
					code: "applied-style",
				})
			}
			return null
		}
		case "begin-scope": {
			const entries = stmt.options?.entries ?? []
			const used = new Set([...ctx.pushTransform(entries, stmt), ...ctx.pushStyle(entries)])
			// without a colour, these change nothing in TikZ either
			reportUnconsumedOptions(entries, used.add("draw").add("fill"), ctx, stmt.line, stmt.column)
			return null
		}
		case "end-tikzpicture":
		case "end-scope":
			ctx.popTransform()
			ctx.popStyle()
			return null
		case "ctikzset": {
			// Settings the Designer has an equivalent for (resistor/inductor/diode style, voltage
			// style and direction, label alignment) are applied; the rest are listed so the user
			// knows they weren't silently lost.
			const csStmt = stmt as CtikzsetStatement
			for (const opt of csStmt.options.entries) {
				const val = opt.value ? `=${opt.value}` : ""
				if (!ctx.checkKnownNumber(opt, "ignored it")) continue
				const done = ctx.applyGlobalOption(opt.key, opt.value) ?? ctx.applyKnownDefault(opt.key, opt.value)
				if (done) {
					ctx.collector.info(`Applied \\ctikzset option "${opt.key}${val}" (${done}).`, {
						line: stmt.line,
						column: stmt.column,
						code: "applied-ctikzset",
					})
					continue
				}
				ctx.collector.info(
					`\\ctikzset option "${opt.key}${val}" was not imported - the Designer has no equivalent setting.`,
					{ line: stmt.line, column: stmt.column, code: "unsupported-ctikzset" }
				)
			}
			return null
		}
		case "usetikzlibrary":
			// Libraries don't change what the drawing commands mean to the importer.
			return null
		case "usepackage": {
			// `\usepackage[european]{circuitikz}` sets the styles like `\ctikzset{european}`.
			if (!stmt.packages.includes("circuitikz")) return null
			const applied: string[] = []
			const skipped: string[] = []
			for (const opt of stmt.options?.entries ?? []) {
				const done = ctx.applyGlobalOption(opt.key, opt.value)
				if (done) applied.push(done)
				else skipped.push(opt.key + (opt.value ? "=" + opt.value : ""))
			}
			if (applied.length > 0)
				ctx.collector.info(`Applied the circuitikz package options: ${applied.join(", ")}.`, {
					line: stmt.line,
					column: stmt.column,
					code: "applied-style",
				})
			if (skipped.length > 0)
				ctx.collector.info(`circuitikz package options not imported: ${skipped.join(", ")}.`, {
					line: stmt.line,
					column: stmt.column,
					code: "unsupported-ctikzset",
				})
			return null
		}
		case "unknown":
			// A diagnostic was already emitted at parse-time; no extra noise here.
			return null
		default:
			return null
	}
}

// ===================================================================================== //
// \draw and \path statements
// ===================================================================================== //

/**
 * Convert a `\draw` statement into one or more save objects. A single `\draw` can produce:
 *  • zero components (if it's malformed or empty),
 *  • one path-symbol (`\draw (a) to[R] (b);`),
 *  • one or more wire segments joined at corner points,
 *  • embedded node components for any inline `node[...]{...}` in the path.
 */
/** @param start the current point at the beginning, for an `edge` */
function transformDraw(
	stmt: DrawStatement,
	ctx: TransformContext,
	transformKeys: Set<string>,
	start?: PathStart
): SavedComponent[] {
	const produced: SavedComponent[] = []

	// 1. Resolve all coordinates in order and note which connector separates each pair.
	const pathEntries = stmt.options?.entries ?? []
	// the nodes on the path inherit its colours
	const textStyle = pathEntries.filter((e) => ["color", "draw", "text"].includes(styleGroup(e)))
	ctx.pushStyle(textStyle)
	const resolved = resolvePathElements(stmt.elements, pathEntries, ctx, stmt.line, start)
	ctx.popStyle()
	const filledByCommand = /^fill/.test(stmt.command)
	const styleEntries = ctx.withInheritedStyle(
		pathEntries,
		filledByCommand || pathEntries.some((e) => e.key.trim() === "fill" && !e.value)
	)
	const pathLineWidth = lineWidthFromOptions(styleEntries)
	// the nodes on the path have its line width, too, unless they set their own
	for (const { el, saves } of resolved.embeddedSources) {
		if (lineWidthFromOptions(el.options?.entries ?? []) !== undefined) continue
		for (const save of saves) if (save.type === "node") saveLineWidth(save, pathLineWidth)
	}
	if (resolved.parts.length === 0 && resolved.edges.length === 0) {
		// Nothing drawable. If there's an embedded node, emit that; otherwise warn.
		if (resolved.embeddedNodes.length > 0) {
			for (const en of resolved.embeddedNodes) produced.push(en)
			return produced
		}
		ctx.collector.info("A \\draw statement didn't have at least two coordinates - ignoring it.", {
			line: stmt.line,
			column: stmt.column,
			code: "transform-draw-sparse",
		})
		return produced
	}

	// Outline and fill of the path's own lines (wires, polygons, shapes). `\draw` strokes them,
	// `\path` only with a `draw` option; `\fill` / `\filldraw` fill.
	const where = { line: stmt.line, column: stmt.column }
	const styleKeys = new Set([...transformKeys, "-"])
	const fillKeys = new Set<string>()
	const drawn = /^(draw|filldraw)/.test(stmt.command) || drawsBorder(pathEntries)
	const pathStroke = extractStrokeFromOptions(styleEntries, drawn, styleKeys, ctx, where)
	const pathFill = extractFillFromOptions(styleEntries, fillKeys, ctx, where, filledByCommand)
	const pathArrows = arrowsFromOptions(styleEntries, styleKeys)
	const corners = roundedCornersFromOptions(styleEntries, styleKeys)
	const reportPathOptions = () => reportUnconsumedOptions(pathEntries, styleKeys, ctx, stmt.line, stmt.column)
	const styled = (save: any) => {
		fillKeys.forEach((key) => styleKeys.add(key))
		if (pathStroke) save.stroke = pathStroke
		if (corners && save.type !== "ellipse") save.roundedCorners = corners
		if (pathFill) save.fill = pathFill
		return save
	}

	// An undrawn outline keeps the Designer's default 1pt, which its size still counts.
	const strokePx = convertDimension(parseDimension(pathStroke.width) ?? { value: 1, unit: "pt" }, "px")
	const topLevelHit = stmt.options ? findSymbolInOptions(stmt.options.entries, ctx, false) : null
	let topLevelApplied = false

	// 2. Each part is a shape, a polygon, or a run of wires and components.
	for (const part of resolved.parts) {
		if (part.kind === "rectangle") produced.push(styled(buildRectangleSave(part.from, part.to, strokePx)))
		else if (part.kind === "ellipse") produced.push(styled(buildEllipseSave(part, strokePx)))
		else if (!addPolygon(part)) addLines(part)
	}
	// the options of `\draw[R] (a) -- (b)` are already reported with the component; wires have no fill
	if (!topLevelApplied) {
		if (!pathFill) fillKeys.forEach((key) => styleKeys.add(key))
		const hasTexts = resolved.embeddedNodes.length > 0 || resolved.edges.length > 0
		if (hasTexts || produced.some((save) => "label" in save)) {
			for (const e of pathEntries) if (styleGroup(e) === "text") styleKeys.add(e.key)
		}
		reportPathOptions()
	}
	produced.push(...resolved.edges)
	for (const en of resolved.embeddedNodes) produced.push(en)
	return produced

	// `(a) -- (b) -- (c) -- cycle` is a polygon. A label node written after it (the way the
	// Designer exports a polygon's label) becomes the polygon's label.
	function addPolygon({ points, connectors, closing }: PathLines): boolean {
		const straight = (c: ResolvedConnector) => c.operator === "--" && !c.toOptions && !c.keyword
		if (!closing || !straight(closing) || !connectors.every(straight) || points.length < 3) return false
		const save: any = styled({ type: "polygon", points })
		const xs = points.map((p) => p.x)
		const ys = points.map((p) => p.y)
		const centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
		const half = { x: (Math.max(...xs) - Math.min(...xs)) / 2, y: (Math.max(...ys) - Math.min(...ys)) / 2 }
		const positionOf = (p: { x: number; y: number }) => {
			const near = (a: number, b: number) => Math.abs(a - b) < 0.05
			if (near(p.x, centre.x) && near(p.y, centre.y)) return "default"
			return DIRECTIONS.find(
				(d) =>
					d.key !== "default" &&
					near(centre.x + half.x * d.direction.x, p.x) &&
					near(centre.y + half.y * d.direction.y, p.y)
			)?.key
		}
		ctx.pushStyle(textStyle)
		const labels = resolved.embeddedSources.map((src) => labelFromNode(src.el, { positionOf }, ctx))
		ctx.popStyle()
		const labelSource = resolved.embeddedSources.find((_, i) => labels[i])
		if (labelSource) {
			save.label = labels.find((label) => label)
			for (const s of labelSource.saves) {
				const i = resolved.embeddedNodes.indexOf(s)
				if (i >= 0) resolved.embeddedNodes.splice(i, 1)
			}
		}
		produced.push(save as SavedComponent)
		return true
	}

	// Walk the connector list and emit a path-symbol for each `to[Symbol=...]` clause, grouping
	// runs of plain connectors (--, -|, |-) into wires. This handles both the simple
	//   \draw (a) to[R=1k] (b);
	// and the chained CircuiTikZ idiom
	//   \draw (a) to[V] (b) to[R] (c) to[R] (d) -- (a);
	// without the chained form collapsing into a single unadorned wire.
	function addLines(part: PathLines) {
		const points = [...part.points]
		const connectors = [...part.connectors]
		if (part.closing) {
			if (!part.closing.toOptions) {
				ctx.collector.info("Closed the path with a wire back to its start point ('cycle').", {
					...where,
					code: "transform-cycle",
				})
			}
			points.push({ ...points[0] })
			connectors.push(part.closing)
		}
		// TikZ only draws arrow tips on the last part of a path, and not if it is closed
		const arrows = part === resolved.parts.at(-1) && !part.closing ? pathArrows : undefined

		// Wire-run buffer state.
		let wireStart = -1
		let wireDirs: string[] = []
		let wireStartArrow: string | undefined
		let wireEndArrow: string | undefined

		const flushWire = (endPointIdx: number) => {
			if (wireStart === -1) return
			const segPoints = points.slice(wireStart, endPointIdx + 1)
			if (segPoints.length >= 2) {
				const save: any = {
					type: "wire",
					points: segPoints,
					directions: wireDirs.slice(),
				}
				const startArrow = arrows?.start ?? wireStartArrow
				const endArrow = arrows?.end ?? wireEndArrow
				if (startArrow) save.startArrow = startArrow
				if (endArrow) save.endArrow = endArrow
				if (pathStroke) save.stroke = pathStroke
				if (corners) save.roundedCorners = corners
				produced.push(save as SavedComponent)
			}
			wireStart = -1
			wireDirs = []
			wireStartArrow = undefined
			wireEndArrow = undefined
		}

		for (let i = 0; i < connectors.length; i++) {
			const c = connectors[i]
			let symbolHit: SymbolHit | null = null
			if (c.toOptions) symbolHit = findSymbolInOptions(c.toOptions.entries, ctx, false)
			// `\draw[R] (a) -- (b)` idiom: top-level symbol applies to the single segment if no
			// to-clause claimed it. We only apply it once.
			if (
				!symbolHit &&
				topLevelHit &&
				!topLevelApplied &&
				resolved.parts.length === 1 &&
				connectors.length === 1
			) {
				symbolHit = topLevelHit
				topLevelApplied = true
			}

			// End markers: `to[R, *-o]` puts a dot at the start and an open circle at the end.
			const poles = polesFromOptions(c.toOptions?.entries, ctx)

			if (symbolHit) {
				flushWire(i)
				produced.push(
					buildPathSymbolSave(symbolHit, points[i], points[i + 1], stmt, ctx, poles, pathStroke.color)
				)
				continue
			}

			// `to[short, -o]` (or just `to[-o]`) is a wire with end markers: the Designer's short
			// (or open) component carries poles, labels, a name and a length, a plain wire doesn't. `to[open]`
			// draws no line at all, so it is always an open.
			const entries = c.toOptions?.entries ?? []
			const has = (k: string) => entries.some((e) => e.key.trim().toLowerCase() === k)
			const annotated = entries.some((e) =>
				/^([lvi][_^<>]*|name|bipole nodes|.*bipoles\/length)$/.test(e.key.trim())
			)
			if (poles || has("open") || (has("short") && annotated)) {
				flushWire(i)
				const kind = has("open") ? "open" : "short"
				produced.push(
					buildShortOpenSave(kind, entries, points[i], points[i + 1], poles, pathStroke.color, ctx, stmt)
				)
				continue
			}

			if (c.keyword === "arc") {
				ctx.collector.info("Imported an arc as a straight wire - the Designer has no curves.", {
					line: c.line,
					column: c.column,
					code: "transform-curve",
				})
			}

			// `.. controls (.) and (.) ..` - the Designer has no curve component, so the segment
			// becomes a straight wire and the report says so.
			if (c.operator === "spline") {
				ctx.collector.info(
					"Imported a curved segment (.. controls ..) as a straight wire - the Designer has no curves.",
					{
						line: c.line,
						column: c.column,
						code: "transform-curve",
					}
				)
			}

			// A `to[...]` clause that named options but matched NO known component would otherwise be
			// degraded to a plain wire without a word. Surface it - imports must never fail silently.
			if (c.toOptions && c.toOptions.entries.length > 0) {
				const unknown = firstUnrecognisedComponentKey(c.toOptions.entries)
				if (unknown) {
					ctx.collector.warning(
						`I don't recognise the component '${unknown}' in to[...] - importing this segment as a plain wire instead.`,
						{
							line: c.line,
							column: c.column,
							code: "transform-unknown-component",
							suggestion:
								"Check the spelling, or use a supported CircuiTikZ component (see the Help tab for the list). Any label/annotation on this segment was dropped.",
						}
					)
				} else {
					reportUnconsumedOptions(c.toOptions.entries, new Set(["short", "-"]), ctx, c.line, c.column)
				}
			}

			// Plain connector - extend the current wire run.
			if (wireStart === -1) wireStart = i
			const op = c.operator
			let dir = "--"
			if (op === "-|") dir = "-|"
			else if (op === "|-") dir = "|-"
			else if (op === "->") wireEndArrow = wireEndArrow ?? "to"
			else if (op === "<-") wireStartArrow = wireStartArrow ?? "to"
			else if (op === "<->") {
				wireStartArrow = wireStartArrow ?? "to"
				wireEndArrow = wireEndArrow ?? "to"
			} else if (op !== "--" && op !== "to" && op !== "spline") {
				ctx.collector.info(`Treating path connector '${op}' as a straight wire.`, {
					line: c.line,
					column: c.column,
					code: "transform-connector",
				})
			}
			wireDirs.push(dir)
		}
		flushWire(points.length - 1)
	}
}

/**
 * An `edge` is a path of its own with the style of the path it is on, and always drawn: `every edge/.style={draw}`
 *
 * @param elements the nodes on it, and its end
 */
function transformEdge(
	{ options, line, column }: TikzPathEdge,
	from: PathStart,
	elements: TikzPathElement[],
	pathEntries: TikzOption[],
	ctx: TransformContext
): SavedComponent[] {
	const isHidden = options?.entries.some((e) => e.key.trim() === "draw" && e.value?.trim() === "none")
	const command = isHidden ? "path" : "draw"
	const connector: TikzPathElement = { kind: "connector", operator: "--", line, column }
	ctx.pushStyle(pathEntries)
	const path: DrawStatement = {
		kind: "draw",
		command,
		options,
		elements: [connector, ...elements],
		line,
		column,
	}
	const saves = transformDraw(path, ctx, new Set(), from)
	ctx.popStyle()
	return saves.filter((save) => {
		const [start, end] = save.type === "wire" ? ((save as { points?: Point[] }).points ?? []) : []
		const isLoop = start && Math.hypot(end.x - start.x, end.y - start.y) < 1e-6
		if (isLoop) {
			ctx.collector.warning("Skipped an edge that ends where it starts - the Designer has no curves.", {
				line,
				column,
				code: "transform-edge",
			})
		}
		return !isLoop
	})
}

// ------------- Resolve a path's elements into a coord / connector sequence --------------- //

/** Lines and components from point to point, without a gap */
interface PathLines {
	kind: "lines"
	/** Concrete points in Designer pixel space */
	points: Point[]
	/** One less than `points`: what joins points[i] to points[i+1] */
	connectors: ResolvedConnector[]
	/** What joins the last point to the first one, if the part ends with `cycle` */
	closing?: ResolvedConnector
}

/** What a path draws, in the order it is written */
type PathPart =
	| PathLines
	| { kind: "rectangle"; from: Point; to: Point }
	/** `rx` and `ry` go from the centre to the outline, along the ellipse's own axes */
	| { kind: "ellipse"; center: Point; rx: Point; ry: Point }

interface PathStart {
	point: Point
	/** if it is a node */
	border: Border | undefined
}

interface ResolvedPath {
	parts: PathPart[]
	/** Embedded `node[...]{...}` save-objects picked up along the path. */
	embeddedNodes: SavedComponent[]
	/** The embedded nodes as written, with their positions (same order as their save objects). */
	embeddedSources: { el: TikzPathEmbeddedNode; pos: { x: number; y: number }; saves: SavedComponent[] }[]
	/** What the edges draw */
	edges: SavedComponent[]
}

interface ResolvedConnector {
	operator: string
	/** A path-keyword picked up between coordinates, e.g. "to", "rectangle", "arc". */
	keyword?: string
	toOptions?: TikzOptionList
	/** Filled in for `.. controls (c1) and (c2) ..` segments. Both points in Designer pixel space. */
	controls?: { c1: { x: number; y: number }; c2: { x: number; y: number } }
	line: number
	column: number
}

function resolvePathElements(
	elements: TikzPathElement[],
	pathEntries: TikzOption[],
	ctx: TransformContext,
	stmtLine: number,
	start?: PathStart
): ResolvedPath {
	const parts: PathPart[] = []
	let lines: PathLines = { kind: "lines", points: [], connectors: [] }
	/** TikZ's current point, and the one before it: nodes are placed between them */
	let last: Point | undefined
	let prev: Point | undefined
	/** If the current point is a node: lines stop at its border */
	let lastBorder: Border | undefined
	/** After `+(1,0)`: the point where relative coordinates still start */
	let relativeStart: Point | undefined
	let inPlot = false
	const embeddedNodes: SavedComponent[] = []
	const embeddedSources: ResolvedPath["embeddedSources"] = []
	const edges: SavedComponent[] = []
	// Nodes written between a connector and its end point (`-- node[midway]{a} (1,0)`) wait for that point.
	let waitingNodes: TikzPathEmbeddedNode[] = []
	/** The last line, where `midway` and `pos` put the nodes after it. A move doesn't change it. */
	let segment: ((t: number) => Point) | undefined
	const placeEmbedded = (el: TikzPathEmbeddedNode, pos: { x: number; y: number }) => {
		if (el.name) ctx.rememberPoint(el.name, pos)
		// `coordinate (a)` only names the point - it must not place a box.
		if (el.command === "coordinate") return
		const saves = buildNodeSaves(
			{ options: el.options, name: el.name, label: el.label, line: el.line, column: el.column },
			pos,
			ctx,
			[]
		)
		embeddedNodes.push(...saves)
		embeddedSources.push({ el, pos, saves })
	}
	/** The path went on with a line between two points. Nodes before the end point are in the middle, unless they say where. */
	const finishSegment = (conn: ResolvedConnector, from: Point, to: Point) => {
		segment = (t) => pointBetween(from, to, t, conn.operator)
		const leadStart = conn.toOptions ? ctx.lastLeadStart(conn.toOptions.entries, from, to) : undefined
		for (const el of waitingNodes) {
			const t = nodePathPosition(el, ctx) ?? 0.5
			placeEmbedded(el, leadStart ? pointBetween(leadStart, to, t) : segment(t))
		}
		waitingNodes = []
	}
	// Pending connector bookkeeping - the operator/keyword collected since the last coordinate.
	let pendingConn: ResolvedConnector | null = null

	/** Ends the lines so far. A single point draws nothing. */
	const finishLines = () => {
		if (lines.connectors.length > 0) parts.push(lines)
		lines = { kind: "lines", points: [], connectors: [] }
	}
	/** The path goes on to `p`, joined by the pending connector. Without one, the pen is lifted. */
	const goTo = (p: Point, border?: Border) => {
		const conn = pendingConn ?? (inPlot && lines.points.length > 0 ? { operator: "--", line: 0, column: 0 } : null)
		let drawn = last && conn ? [last, p] : undefined
		if (conn?.keyword === "rectangle" && last) {
			finishLines()
			parts.push({ kind: "rectangle", from: last, to: p })
		} else if (conn && conn.keyword !== "grid" && last) {
			// after a shape or `cycle`, the lines go on from the current point
			if (lines.points.length === 0) lines.points.push(last)
			const corner = cornerOf(last, p, conn.operator)
			if (lastBorder) {
				// the lines before it have ended on the other side of the node
				finishLines()
				lines.points.push(lastBorder(corner ?? p))
			}
			const from = lines.points.at(-1)
			const to = border ? border(corner ?? last) : p
			lines.points.push(to)
			lines.connectors.push(conn)
			// here, since the rest of the path can already use the name
			if (conn.toOptions) ctx.rememberPathComponent(conn.toOptions.entries, from, to)
			drawn = [from, to]
		} else {
			finishLines()
			lines.points.push(p)
		}
		prev = last
		last = p
		lastBorder = border
		relativeStart = undefined
		pendingConn = null
		if (drawn) finishSegment(conn, drawn[0], drawn[1])
	}
	const addArcOrEllipse = (el: TikzPathUnknown, keyword: string) => {
		if (!last) return
		const shape = roundShape(el, keyword, ctx)
		if (!shape) {
			ctx.collector.warning(`Couldn't read the size of the ${keyword} - skipping it.`, {
				line: el.line,
				column: el.column,
				code: "transform-round-shape",
				suggestion: "Supported forms are `circle[radius=1]`, `ellipse (2 and 1)` and `arc (0:90:1)`.",
			})
			return
		}
		const { rx, ry, start, end } = shape
		const onEllipse = (deg: number) => {
			const angle = (deg * Math.PI) / 180
			return ctx.vectorToDesigner(rx * Math.cos(angle), ry * Math.sin(angle))
		}
		// an arc begins at the current point, a circle and an ellipse are around it
		const from = keyword === "arc" ? onEllipse(start) : { x: 0, y: 0 }
		const center = { x: last.x - from.x, y: last.y - from.y }
		if (keyword !== "arc" || Math.abs(end - start) >= 360) {
			parts.push({
				kind: "ellipse",
				center,
				rx: ctx.vectorToDesigner(rx, 0),
				ry: ctx.vectorToDesigner(0, ry),
			})
		}
		if (keyword !== "arc" || (end - start) % 360 === 0) return
		const to = onEllipse(end)
		pendingConn = { operator: "--", keyword: "arc", line: el.line, column: el.column }
		goTo({ x: center.x + to.x, y: center.y + to.y })
	}

	const flushPendingIfCoordinatePresent = () => {
		// When a connector was declared but didn't get a trailing coordinate (e.g. trailing "--"),
		// we drop it silently.
		pendingConn = null
	}

	if (start) goTo(start.point, start.border)
	for (let i = 0; i < elements.length; i++) {
		const el = elements[i]
		if (el.kind === "connector" || el.kind === "to" || el.kind === "controls") inPlot = false
		switch (el.kind) {
			case "coord": {
				const from = relativeStart ?? last
				const isRelative =
					el.relative && !!from && el.coord.kind !== "named" && el.coord.kind !== "intersection"
				const abs = coordToAbsolute(el.coord, ctx, from, el.line, isRelative)
				if (!abs) break
				goTo(isRelative ? { x: from.x + abs.x, y: from.y + abs.y } : abs)
				if (el.isAside) relativeStart = from ?? ctx.toDesigner(0, 0)
				break
			}
			case "named-point": {
				const named = ctx.resolveReference(el.name, el.anchor, el)
				const pt = named && el.shift ? applyCoordShift(named, el.shift, ctx) : named
				if (!pt) {
					ctx.collector.warning(`Named point '${el.name}' isn't defined - skipping the coordinate.`, {
						line: el.line,
						column: el.column,
						code: "transform-named-point",
						suggestion:
							"Named points must be declared with \\coordinate or \\node earlier in the file, before they are used.",
					})
					flushPendingIfCoordinatePresent()
					break
				}
				goTo(pt, el.anchor || el.shift ? undefined : ctx.borderOf(el.name))
				break
			}
			case "cycle": {
				if (lastBorder) {
					// LaTeX closes the part of the path that starts at this node, which has no lines yet
					finishLines()
				} else if (lines.connectors.length > 0) {
					const closing = pendingConn ?? { operator: "--", line: el.line, column: el.column }
					lines.closing = closing
					prev = last
					last = lines.points[0]
					relativeStart = undefined
					finishLines()
					finishSegment(closing, prev, last)
				}
				pendingConn = null
				break
			}
			case "connector": {
				// Multiple connectors in a row usually means the source wrote something like "-- --";
				// just use the latest one.
				pendingConn = { operator: el.operator, line: el.line, column: el.column }
				break
			}
			case "to": {
				// "to[options]" - like a single connector with options attached.
				pendingConn = {
					operator: "to",
					keyword: "to",
					toOptions: el.options,
					line: el.line,
					column: el.column,
				}
				break
			}
			case "edge": {
				const end = elements.findIndex((each, j) => j > i && each.kind !== "embedded-node")
				if (last && ["coord", "named-point"].includes(elements[end]?.kind)) {
					// here, since the rest of the path can already use its names
					edges.push(
						...transformEdge(
							el,
							{ point: last, border: lastBorder },
							elements.slice(i + 1, end + 1),
							pathEntries,
							ctx
						)
					)
					i = end
				} else {
					ctx.collector.warning("Skipped an edge without a start or an end.", {
						line: el.line,
						column: el.column,
						code: "transform-edge",
					})
				}
				break
			}
			case "controls": {
				// `.. controls (c1) and (c2) ..` - resolve both control points into Designer pixel
				// space and attach to a pending connector with operator "spline". transformDraw
				// imports it as a straight wire and notes that in the report.
				const c1 = coordToAbsolute(el.c1, ctx, last, el.line)
				const c2 = coordToAbsolute(el.c2, ctx, last, el.line)
				if (c1 && c2) {
					pendingConn = {
						operator: "spline",
						line: el.line,
						column: el.column,
						controls: { c1, c2 },
					}
				} else {
					ctx.collector.warning(
						"Couldn't resolve control points on a `..controls..` segment - falling back to a straight wire.",
						{ line: el.line, column: el.column, code: "transform-controls-resolve" }
					)
					pendingConn = { operator: "--", line: el.line, column: el.column }
				}
				break
			}
			case "embedded-node": {
				// `node ... at (x,y)` names its own position.
				if (el.at) {
					const at = coordToAbsolute(el.at, ctx, undefined, el.line)
					if (!at) break
					if (el.name) ctx.rememberPoint(el.name, at)
					if (el.command !== "coordinate") placeEmbedded(el, at)
					break
				}
				// `-- node[midway]{a} (1,0)`: the node belongs to the segment that is still being written.
				if (pendingConn && last) {
					waitingNodes.push(el)
					break
				}
				// `(1,0) node[near end]{a}` sits on the segment that just ended; without `pos` it sits on the point.
				const t = nodePathPosition(el, ctx)
				const pos = t !== undefined && segment ? segment(t) : last
				if (pos) {
					placeEmbedded(el, pos)
				} else {
					ctx.collector.info("An inline node appeared before any coordinate - skipping it.", {
						line: el.line,
						column: el.column,
						code: "transform-embedded-node-orphan",
					})
				}
				break
			}
			case "unknown-element": {
				const keyword = el.source.trim()
				if (inPlot && keyword.startsWith("coordinates")) break
				const where = { line: el.line, column: el.column }
				if (keyword === "circle" || keyword === "ellipse" || keyword === "arc") {
					addArcOrEllipse(el, keyword)
					break
				}
				reportUnconsumedOptions(el.options?.entries ?? [], new Set(), ctx, el.line, el.column)
				if (keyword === "rectangle") {
					pendingConn = { operator: "--", keyword, ...where }
					break
				}
				if (keyword === "grid") {
					ctx.collector.warning("Skipped a grid - the Designer has no component for it.", {
						...where,
						code: "transform-grid",
					})
					pendingConn = { operator: "--", keyword, ...where }
					break
				}
				if (keyword.startsWith("plot")) {
					inPlot = true
					ctx.collector.info("Imported a plot as straight wires between its points.", {
						...where,
						code: "transform-path-keyword",
					})
					break
				}
				// Any other keyword is a straight connection.
				if (pendingConn) {
					pendingConn.keyword = keyword || pendingConn.keyword
				} else {
					pendingConn = { operator: "--", keyword, ...where }
					ctx.collector.info(
						`Path keyword '${keyword}' isn't fully supported - treating it as a straight connection.`,
						{ ...where, code: "transform-path-keyword" }
					)
				}
				break
			}
		}
	}

	// Nodes still waiting for an end point that never came sit on the last point.
	finishLines()
	if (waitingNodes.length > 0 && last) {
		for (const el of waitingNodes) placeEmbedded(el, last)
	}
	void stmtLine // reserved for future "path didn't start with a coordinate" diagnostics
	return { parts, embeddedNodes, embeddedSources, edges }
}

/**
 * The radii (px) and angles (degrees) of `circle (1)`, `ellipse (2 and 1)`, `arc (0:90:1)` and their forms with options,
 * e.g. `circle[radius=1]`. Undefined if something is missing.
 */
function roundShape(
	el: TikzPathUnknown,
	keyword: string,
	ctx: TransformContext
): { rx: number; ry: number; start: number; end: number } | undefined {
	let radii = el.argument
	let start: number | undefined
	let end: number | undefined
	if (keyword === "arc" && radii !== undefined) {
		const [from, to, ...rest] = radii.split(":")
		start = Number(from)
		end = Number(to)
		radii = rest.join(":")
	}
	const [x, y] = radii?.split(/\s+and\s+/) ?? []
	let rx = x === undefined ? undefined : dimensionToPx(x, "cm")
	let ry = y === undefined ? rx : dimensionToPx(y, "cm")
	let delta: number | undefined
	const consumed = new Set<string>()
	for (const e of el.options?.entries ?? []) {
		const key = e.key.trim()
		const length = dimensionToPx(e.value ?? "", "cm")
		if (key === "radius") rx = ry = length
		else if (key === "x radius") rx = length
		else if (key === "y radius") ry = length
		else if (key === "start angle") start = Number(e.value)
		else if (key === "end angle") end = Number(e.value)
		else if (key === "delta angle") delta = Number(e.value)
		else continue
		consumed.add(e.key)
	}
	reportUnconsumedOptions(el.options?.entries ?? [], consumed, ctx, el.line, el.column)
	if (keyword !== "arc") start = end = 0
	else if (delta !== undefined) {
		if (start === undefined) start = end - delta
		else end ??= start + delta
	}
	return [rx, ry, start, end].every(Number.isFinite) ? { rx, ry, start, end } : undefined
}

function cornerOf(from: Point, to: Point, operator: string): Point | undefined {
	if (operator === "-|") return { x: to.x, y: from.y }
	if (operator === "|-") return { x: from.x, y: to.y }
	return undefined
}

/** The point at `t` (0 = start, 1 = end) of a line. As in TikZ, the corner of `-|` and `|-` is at 0.5. */
function pointBetween(from: Point, to: Point, t: number, operator = "--"): Point {
	const along = (a: Point, b: Point, part: number) => ({
		x: a.x + (b.x - a.x) * part,
		y: a.y + (b.y - a.y) * part,
	})
	const corner = cornerOf(from, to, operator)
	if (!corner) return along(from, to, t)
	return t < 0.5 ? along(from, corner, 2 * t) : along(corner, to, 2 * t - 1)
}

/** Where along its segment `midway`, `near end`, `pos=0.3`, ... put a node (0 = start, 1 = end). */
function nodePathPosition(el: TikzPathEmbeddedNode, ctx: TransformContext): number | undefined {
	const named: Record<string, number> = {
		"at start": 0,
		"very near start": 0.125,
		"near start": 0.25,
		"midway": 0.5,
		"near end": 0.75,
		"very near end": 0.875,
		"at end": 1,
	}
	for (const e of el.options?.entries ?? []) {
		const key = e.key.trim()
		if (key in named && !e.value) return named[key]
		if (key === "pos" && e.value) {
			const v = ctx.readNumber(e)
			if (v !== undefined) return v
		}
	}
	return undefined
}

// ------------- Path-symbol detection --------------------------------------------------- //

/** The symbol that an option list names */
interface SymbolHit {
	symbol: LibraryComponent
	/** the options with the value of the name as an option of its own: `V=5` is `V, v=5` */
	options: TikzOption[]
	/** the option list as it is written */
	source: TikzOption[]
	matchedKey: string
}

/**
 * Walk option entries looking for the first one whose key matches a known symbol's tikzName -
 * directly or through the CircuiTikZ short-form alias table.
 * `nodeMode` restricts to node symbols for \node statements.
 * `matchedKey` is the original option key the user wrote (e.g. "R") - needed later to recognise
 * the "R=1k" label idiom when the symbol's long tikzName is "american resistor".
 */
function findSymbolInOptions(entries: TikzOption[], ctx: TransformContext, nodeMode: boolean): SymbolHit | null {
	for (const e of entries) {
		const candidate = ctx.findSymbol(e.key)
		if (candidate && (candidate.type === "node") === nodeMode) {
			const annotation = annotationOfName(e.key)
			// `V=5` is `V, v=5`
			const options =
				annotation === "l" ? entries : (
					entries.flatMap((other) =>
						other === e ?
							[{ ...e, value: undefined }, ...(e.value ? [{ ...e, key: annotation }] : [])]
						:	[other]
					)
				)
			return { symbol: candidate, options, source: entries, matchedKey: e.key }
		}
	}
	return null
}

/**
 * Keys that legitimately appear inside `to[...]` WITHOUT naming a component: `short`/`open` mean
 * "just a wire", and the rest are styling / label / annotation keys the extract* helpers handle.
 * Used to decide whether an unresolved `to[...]` clause is a deliberate wire or an UNKNOWN component
 * that would otherwise be degraded to a wire silently (reviewer: imports must never fail silently).
 */
const NON_COMPONENT_TO_KEYS = new Set<string>([
	// deliberate wires
	"short",
	"open",
	// primary label idiom + label placement
	"l",
	"l_",
	"l^",
	"a",
	"a_",
	"a^",
	"label",
	"label distance",
	"name",
	"n",
	// voltage / current annotations (bare and directional forms)
	"v",
	"v_",
	"v^",
	"v<",
	"v>",
	"v<^",
	"v>^",
	"v_<",
	"v_>",
	"v^<",
	"v^>",
	"i",
	"i_",
	"i^",
	"i<",
	"i>",
	"i_<",
	"i_>",
	"i^<",
	"i^>",
	"f",
	"f_",
	"f^",
	"voltage",
	"current",
	"voltage/distance from node",
	"voltage/bump b",
	"voltage/shift",
	"current/distance",
	// generic drawing styles
	"color",
	"draw",
	"fill",
	"thick",
	"thin",
	"very thick",
	"ultra thick",
	"semithick",
	"dashed",
	"dotted",
	"dash dot",
	"solid",
	"line width",
	"dash pattern",
	"mirror",
	"invert",
	"scale",
	"rotate",
	"pos",
	"midway",
	"near start",
	"near end",
	"bend left",
	"bend right",
	"out",
	"in",
	"looseness",
	"->",
	"<-",
	"<->",
	"-",
])

/**
 * Given a `to[...]` clause that matched NO component symbol, return the option key that most likely
 * WAS meant to be a component (so we can warn instead of silently importing a wire), or null when
 * the clause is a deliberate/styled wire. Heuristic: the first key that isn't a known non-component
 * (wire / label / style / annotation) key.
 */
function firstUnrecognisedComponentKey(entries: TikzOption[]): string | null {
	for (const e of entries) {
		const k = e.key.trim()
		if (!k) continue
		if (!e.value && POLE_KEY.test(k)) continue
		if (NON_COMPONENT_TO_KEYS.has(k.toLowerCase())) {
			// short/open are explicit wires - a deliberate wire, never flag the whole clause.
			if (k.toLowerCase() === "short" || k.toLowerCase() === "open") return null
			continue
		}
		return k
	}
	return null
}

// ------------- Option extraction helpers ----------------------------------------------- //

/**
 * Extract voltage information from a component's option list.
 * Recognises keys: `v`, `v^`, `v_`, `v>`, `v<`, and combined forms like `v^>`, `v_<`.
 * Also captures: `voltage/distance from node`, `voltage/bump b`, `voltage/shift`, `voltage` (style). Components with a
 * value of their own only use the key `bipoles/<kind>/voltage/bump b`: the other key is reported, not imported.
 * Returns the save-object fragment that model/features/voltage.ts reads, or null.
 */
function extractVoltageFromOptions(
	componentName: string,
	entries: TikzOption[],
	consumed: Set<string>,
	ctx: TransformContext
): { label: string; pos?: string; dir?: string; dist?: number; bump?: number; shift?: number; style?: string } | null {
	let voltageLabel: string | undefined
	let pos: string | undefined
	let dir: string | undefined
	let dist: number | undefined
	let bump: number | undefined
	let shift: number | undefined
	let style: string | undefined
	const distanceKey = voltageSetting(componentName, "distance from node").key
	const bumpKey = voltageSetting(componentName, "bump b").key

	for (const e of entries) {
		const k = e.key
		const setting = k.replace(/^(\/tikz\/)?circuitikz\//, "")
		// Match voltage key patterns: v, v^, v_, v>, v<, v^>, v_<, v>^, v<_, etc.
		if (/^v[_^]?[<>]?$/.test(k) || /^v[<>][_^]?$/.test(k)) {
			if (e.value) voltageLabel = labelText(e.value)
			// Parse position (^ or _) and direction (> or <) from the key
			for (const ch of k.slice(1)) {
				if (ch === "^" || ch === "_") pos = ch
				if (ch === ">" || ch === "<") dir = ch
			}
			consumed.add(k)
		} else if (setting === distanceKey && e.value) {
			dist = ctx.readNumber(e)
			if (dist !== undefined) consumed.add(k)
		} else if (setting === bumpKey && e.value) {
			bump = ctx.readNumber(e)
			if (bump !== undefined) consumed.add(k)
		} else if (setting === "voltage/shift" && e.value) {
			shift = ctx.readNumber(e)
			if (shift !== undefined) consumed.add(k)
		} else if (k === "voltage" && e.value) {
			// `voltage=european` sets the voltage display style
			style = e.value
			consumed.add(k)
		}
	}

	if (!voltageLabel) return null
	const result: {
		label: string
		pos?: string
		dir?: string
		dist?: number
		bump?: number
		shift?: number
		style?: string
	} = { label: voltageLabel }
	if (pos) result.pos = pos
	if (dir) result.dir = dir
	if (dist !== undefined) result.dist = dist
	if (bump !== undefined) result.bump = bump
	if (shift !== undefined) result.shift = shift
	if (style) result.style = style
	return result
}

/**
 * Extract current information from a component's option list.
 * Recognises keys: `i`, `i^`, `i_`, `i>`, `i<`, and combined forms.
 * Also captures: `current/distance`.
 * Returns the save-object fragment that model/features/current.ts reads, or null.
 */
function extractCurrentFromOptions(
	entries: TikzOption[],
	consumed: Set<string>,
	ctx: TransformContext
): { label: string; below?: boolean; backwards?: boolean; start?: boolean; dist?: number } | null {
	let currentLabel: string | undefined
	let below: boolean | undefined
	let backwards: boolean | undefined
	let start: boolean | undefined
	let dist: number | undefined

	for (const e of entries) {
		const k = e.key
		// Match current key patterns: i, i^, i_, i>, i<, i>^, i_<, i^>, i<_, etc.
		if (/^i[_^]?[<>]?$/.test(k) || /^i[<>][_^]?$/.test(k)) {
			if (e.value) currentLabel = labelText(e.value)
			const modifiers = k.slice(1)
			for (const ch of modifiers) {
				if (ch === "_") below = true
				if (ch === "^") below = false
				if (ch === "<") backwards = true
				if (ch === ">") backwards = false
			}
			// The order says where the arrow sits: i>^ (direction first) is at the start, i^> at
			// the end. With one modifier the position is the component's default.
			if (modifiers.length >= 2) start = modifiers[0] === ">" || modifiers[0] === "<"
			consumed.add(k)
		} else if (k === "current/distance" && e.value) {
			dist = ctx.readNumber(e)
			if (dist !== undefined) consumed.add(k)
		}
	}

	if (!currentLabel) return null
	const result: { label: string; below?: boolean; backwards?: boolean; start?: boolean; dist?: number } = {
		label: currentLabel,
	}
	if (below !== undefined) result.below = below
	if (backwards !== undefined) result.backwards = backwards
	if (start !== undefined) result.start = start
	if (dist !== undefined) result.dist = dist
	return result
}

/**
 * Extract the component label from the option list.
 * Recognises keys: `l`, `l_`, `l^`, and `label distance`.
 * Returns the save-object fragment that model/features/pathLabel.ts reads, or null.
 */
function extractPathLabelFromOptions(
	entries: TikzOption[],
	consumed: Set<string>
): { value: string; otherSide?: boolean; distance?: string; color?: string } | null {
	let labelValue: string | undefined
	let otherSide: boolean | undefined
	let color: string | undefined
	let distanceCm: number | undefined

	for (const e of entries) {
		const k = e.key
		if (k === "l" || k === "l_" || k === "l^") {
			if (e.value) {
				// `l={\textcolor{...}{$R_1$}}` is how the Designer writes a coloured label.
				const split = splitTextColor(stripBraces(e.value))
				color = split.color ? cssToHex(split.color) : undefined
				labelValue = labelText(split.body)
			}
			if (k === "l_") otherSide = true
			consumed.add(k)
		} else if (k === "label distance" && e.value) {
			const d = parseDimension(e.value)
			if (!d) continue
			distanceCm = convertDimension(d, "cm")
			consumed.add(k)
		}
	}

	if (!labelValue) return null
	const result: { value: string; otherSide?: boolean; distance?: string; color?: string } = { value: labelValue }
	if (otherSide) result.otherSide = otherSide
	// The Designer's label distance is CircuiTikZ's plus 0.12cm (its export subtracts that again).
	if (distanceCm !== undefined && Number.isFinite(distanceCm)) result.distance = roundTo(distanceCm + 0.12, 6) + "cm"
	if (color) result.color = color
	return result
}

function roundTo(n: number, digits: number): number {
	const f = 10 ** digits
	return Math.round(n * f) / f + 0
}

/**
 * Extract stroke information from a component's option list.
 * Recognises: `color=`, `draw=`, `line width=`, `draw opacity=`,
 * and keyword shortcuts `thick`, `thin`, `very thick`, `ultra thick`, etc.
 * Also recognises dash patterns: `dashed`, `dotted`, `densely dashed`, etc.
 * Returns the save-object fragment that model/features/stroke.ts reads, or null.
 */
/** A colour option value as CSS `rgb(...)`; colours it can't read are noted in the report. */
function colorOption(
	value: string | undefined,
	key: string,
	ctx: TransformContext,
	where: { line: number; column: number }
): string | undefined {
	const css = tikzColorToCss(value)
	if (!css && value) {
		ctx.collector.info(`I can't read the colour '${value}' in ${key}= - kept the default colour.`, {
			...where,
			code: "transform-color",
			suggestion: "Use a base colour (red, blue, ...) or the form {rgb,255:red,R;green,G;blue,B}.",
		})
	}
	return css
}

const WIDTH_KEYWORDS: Record<string, number> = {
	"ultra thin": 0.1,
	"very thin": 0.2,
	"thin": 0.4,
	"semithick": 0.6,
	"thick": 0.8,
	"very thick": 1.2,
	"ultra thick": 1.6,
}

/** The line width in pt that an option sets (`line width=1pt`, `thick`), or undefined */
function lineWidthOf(e: TikzOption): number | undefined {
	const k = e.key.trim()
	const v = e.value?.trim()
	if (k === "line width" && v) {
		const d = parseDimension(v)
		const width = d && convertDimension(d, "pt")
		return width >= 0 ? width : undefined
	}
	return !v && Object.hasOwn(WIDTH_KEYWORDS, k) ? WIDTH_KEYWORDS[k] : undefined
}

/** The line width in pt of a list of options: the last one that sets it */
function lineWidthFromOptions(entries: TikzOption[], consumed?: Set<string>): number | undefined {
	let width: number | undefined
	for (const e of entries) {
		const own = lineWidthOf(e)
		if (own === undefined) continue
		width = own
		consumed?.add(e.key)
	}
	return width
}

/** `<class>/thickness=4` of a symbol, e.g. `resistors/thickness`, if it changes the symbol */
function thicknessFromOptions(key: string | undefined, entries: TikzOption[], consumed: Set<string>) {
	let thickness: number | undefined
	for (const e of entries) {
		const value = e.value?.trim()
		if (e.key.trim().replace(/^(\/tikz\/)?circuitikz\//, "") !== key || !/^(\d+\.?\d*|\.\d+)$/.test(value ?? "")) {
			continue
		}
		thickness = Number(value)
		consumed.add(e.key)
	}
	return thickness
}

/** `rounded corners`, without a value TikZ's default */
function roundedCornersFromOptions(
	entries: TikzOption[],
	consumed: Set<string>
): { value: number; unit: "pt" } | undefined {
	const corners = entries.findLast((e) => e.key.trim() === "rounded corners")
	const d = corners?.value === undefined ? { value: 4, unit: "pt" } : parseDimension(corners.value)
	if (!corners || !d) return undefined
	consumed.add(corners.key)
	return { value: roundTo(convertDimension(d, "pt"), 6), unit: "pt" }
}

/** Saves the line width of a symbol, a missing one is TikZ's default */
function saveLineWidth(save: any, width: number | undefined) {
	if (width !== undefined && width !== DEFAULT_LINE_WIDTH) save.lineWidth = roundTo(width, 6) + "pt"
}

const DASH_KEYWORDS: Record<string, string> = {
	"solid": "solid",
	"dotted": "dotted",
	"densely dotted": "denselydotted",
	"loosely dotted": "looselydotted",
	"dashed": "dashed",
	"densely dashed": "denselydashed",
	"loosely dashed": "looselydashed",
	"dash dot": "dashdot",
	"densely dash dot": "denselydashdot",
	"loosely dash dot": "looselydashdot",
	"dash dot dot": "dashdotdot",
	"densely dash dot dot": "denselydashdotdot",
	"loosely dash dot dot": "looselydashdotdot",
}

/**
 * The outline of a shape, polygon or wire. `drawn` says whether TikZ draws it at all (`\draw`, or
 * a `draw` option); an undrawn outline is saved as invisible. A drawn one without `line width`
 * gets TikZ's default 0.4pt.
 */
function extractStrokeFromOptions(
	entries: TikzOption[],
	drawn: boolean,
	consumed: Set<string>,
	ctx: TransformContext,
	where: { line: number; column: number }
): { color?: string; opacity?: number; width?: string; style?: string } {
	const stroke: { color?: string; opacity?: number; width?: string; style?: string } = {}
	let widthPt: number | undefined
	let dashPattern: string | undefined
	for (const e of entries) {
		const k = e.key.trim()
		const v = e.value?.trim()
		if (k === "draw") {
			if (v && v !== "none") stroke.color = colorOption(v, k, ctx, where) ?? stroke.color
		} else if (k === "color" && v) {
			stroke.color = colorOption(v, k, ctx, where) ?? stroke.color
		} else if ((k === "draw opacity" || k === "opacity") && v) {
			const o = ctx.readNumber(e)
			if (o === undefined) continue
			stroke.opacity = o
		} else if (lineWidthOf(e) !== undefined) {
			widthPt = lineWidthOf(e)
		} else if (k in DASH_KEYWORDS && !v) {
			stroke.style = DASH_KEYWORDS[k]
		} else if (k === "dash pattern" && v) {
			dashPattern = v
		} else if (!v && tikzColorToCss(k)) {
			// `\draw[red]`: a bare colour colours the line.
			stroke.color = tikzColorToCss(k)
		} else {
			continue
		}
		consumed.add(e.key)
	}
	if (!drawn) return { opacity: 0 }
	widthPt = widthPt ?? 0.4
	stroke.width = roundTo(widthPt, 6) + "pt"
	if (dashPattern && !stroke.style) {
		const ratios = dashPatternRatios(dashPattern, widthPt)
		const match =
			ratios &&
			strokeStyles.find(
				(c) =>
					c.dasharray.length === ratios.length &&
					c.dasharray.every((r, i) => Math.abs(r - ratios[i]) < 0.01 * Math.max(1, r))
			)
		if (match) stroke.style = match.key
		else
			ctx.collector.info(
				`The dash pattern {${stripBraces(dashPattern)}} isn't one of the Designer's line styles - imported a solid line.`,
				{
					...where,
					code: "transform-dash",
				}
			)
	}
	if (stroke.style === "solid") delete stroke.style
	return stroke
}

function extractFillFromOptions(
	entries: TikzOption[],
	consumed: Set<string>,
	ctx: TransformContext,
	where: { line: number; column: number },
	/** `\fill` / `\filldraw`: filled even without a `fill` option. */
	filledByCommand = false
): { color?: string; opacity?: number } | null {
	let color: string | undefined
	let opacity: number | undefined
	let filled = filledByCommand

	for (const e of entries) {
		const k = e.key.trim()
		if (k === "fill") {
			if (e.value && e.value.trim() !== "none") color = colorOption(e.value, k, ctx, where)
			else if (!e.value) filled = true
			consumed.add(e.key)
		} else if (k === "fill opacity" && e.value) {
			opacity = ctx.readNumber(e)
			if (opacity !== undefined) consumed.add(e.key)
		} else if (color && styleGroup(e) === "color") {
			// `fill=yellow, red`: the last one counts
			color = tikzColorToCss(e.value ?? k) ?? color
			consumed.add(e.key)
		}
	}
	// `fill` without a colour uses the current colour: a bare colour option, else black.
	if (filled && !color) {
		const cssOf = (e: TikzOption) =>
			e.key.trim() === "color" ? tikzColorToCss(e.value)
			: e.value ? undefined
			: tikzColorToCss(e.key.trim())
		const bare = entries.findLast(cssOf)
		color = bare ? cssOf(bare) : "rgb(0,0,0)"
		if (bare) consumed.add(bare.key)
	}

	if (!color && opacity === undefined) return null
	const result: { color?: string; opacity?: number } = {}
	if (color) result.color = color
	if (opacity !== undefined && !isNaN(opacity)) result.opacity = opacity
	return result
}

/**
 * A symbol's own colours, as the Designer saves them.
 *
 * @param inTo whether these are the options of `to[…]`. There, only `color=` and `fill=` color the symbol.
 */
function symbolColorsFromOptions(
	entries: TikzOption[],
	consumed: Set<string>,
	ctx: TransformContext,
	where: { line: number; column: number },
	inTo = false
): { drawColor?: string; fillColor?: string } {
	const out: { drawColor?: string; fillColor?: string } = {}
	for (const e of entries) {
		const k = e.key.trim()
		if (((k === "draw" && !inTo) || k === "color") && e.value) {
			const c = colorOption(e.value, k, ctx, where)
			if (c) out.drawColor = c
			consumed.add(e.key)
		} else if (k === "fill" && e.value) {
			const c = colorOption(e.value, k, ctx, where)
			if (c) out.fillColor = c
			consumed.add(e.key)
		} else if (!inTo && !e.value && tikzColorToCss(k)) {
			out.drawColor = tikzColorToCss(k)
			consumed.add(e.key)
		}
	}
	return out
}

/** What an option sets that a scope passes on to its paths and nodes, or undefined */
function styleGroup(e: TikzOption): string | undefined {
	const k = e.key.trim()
	const v = e.value?.trim()
	if (lineWidthOf(e) !== undefined) return "width"
	if (k === "dash pattern" || (k in DASH_KEYWORDS && !v)) return "dash"
	if (k === "rounded corners" || k === "sharp corners") return "corners"
	// only the colours: `draw` and `fill` of a scope don't draw or fill its paths
	if (k === "color" || k === "draw" || k === "fill") return v && v !== "none" ? k : undefined
	if (k === "opacity" || k === "draw opacity" || k === "fill opacity") return v ? k : undefined
	if (k === "text") return v && tikzColorToCss(v) ? k : undefined
	if (v) return undefined
	if (k === "-" || arrowsFromOptions([e], new Set())) return "arrows"
	return tikzColorToCss(k) ? "color" : undefined
}

/** The inherited options that the own ones don't replace. As in TikZ, `red` also replaces `draw=…`, `fill=…` and `text=…`. */
function notOverridden(inherited: TikzOption[], own: TikzOption[]): TikzOption[] {
	const groups = new Set(own.map(styleGroup))
	if (groups.has("color")) groups.add("draw").add("fill").add("text")
	return inherited.filter((e) => !groups.has(styleGroup(e)))
}

/** Arrow tips written as an option, e.g. `stealth-stealth reversed`, `-latex`, `->`. */
function arrowsFromOptions(entries: TikzOption[], consumed: Set<string>): { start?: string; end?: string } | undefined {
	const tip = (name: string) => {
		const n = name.trim()
		if (n === ">" || n === "<") return arrowTipChoices.find((t) => t.key === "to")
		return arrowTipChoices.find((t) => t.tikz !== "" && t.tikz === n)
	}
	for (const e of entries) {
		if (e.value) continue
		const k = e.key.trim()
		for (let i = 0; i < k.length; i++) {
			if (k[i] !== "-") continue
			const a = k.slice(0, i).trim()
			const b = k.slice(i + 1).trim()
			const ta = a ? tip(a) : undefined
			const tb = b ? tip(b) : undefined
			if ((a && !ta) || (b && !tb) || (!ta && !tb)) continue
			consumed.add(e.key)
			return { start: ta?.key, end: tb?.key }
		}
	}
	return undefined
}

/** The numbers of the panel which are lengths: it has them in pt, `seven seg/thickness=1mm` is 2.8453 */
const PT_NUMBERS = new Set(
	LIBRARY.flatMap((component) => component.numbers ?? [])
		.map((number) => number.key)
		.filter((key) => OPTIONS.params[key] === "length")
)
const LENGTH = new RegExp(`^[-+]?(\\d+\\.?\\d*|\\.\\d+)\\s*(${Object.keys(UNIT_PT).join("|")})$`)

/** A key of CircuiTikZ that the drawing knows, with its value: `nobodydiode` is `bodydiode: false` */
function parseKnownOption(rawKey: string, rawValue: string | undefined): [string, OptionValue] | undefined {
	const key = rawKey.trim().replace(/^(\/tikz\/)?circuitikz\//, "")
	const text = rawValue
		?.trim()
		.replace(/^\{(.*)\}$/, "$1")
		.trim()
	const onKey = Object.entries(OFF_KEYS).find(([, off]) => off === key)?.[0]
	let parsed: [string, OptionValue]
	if (text === undefined) {
		parsed = onKey ? [onKey, false] : [key, true]
	} else if (OPTIONS.handlers[`/tikz/circuitikz/${key}`]?.choice) {
		parsed = [key, text]
	} else if (text === "true" || text === "false") {
		parsed = [key, text === "true"]
	} else if (PT_NUMBERS.has(key) && LENGTH.test(text)) {
		parsed = [key, Number(toPt(text).toFixed(4))]
	} else {
		// the zeros at the start of `seven seg/bits=0110000` count
		const isDigits = /^0\d/.test(text) && OPTIONS.params[key] === "string"
		parsed = [key, !isDigits && /^-?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : text]
	}
	return isKnownDefault(...parsed) ? parsed : undefined
}

/** The value of `t={A, B}` as TeX reads it. The braces of `{A}{B}` don't belong together. */
function withoutBraces(value: string): string {
	const text = value.trim()
	return /^\{.*\}$/s.test(text) && hasClosedBraces(text.slice(1, -1)) ? text.slice(1, -1).trim() : text
}

/**
 * Saves the options which the library doesn't list but the symbol reads: CircuiTikZ's own value of a choice
 * (`thyristor style=legacy`) and the settings that keepLook writes into a component (`bipoles/thickness=5`).
 */
function saveOtherOptions(
	save: any,
	entries: TikzOption[],
	consumed: Set<string>,
	ctx: TransformContext,
	symbol?: LibraryComponent
): void {
	const offered = new Set(symbol?.choices.flatMap((choice) => choice.options.map((o) => parseOption(o.name)[0])))
	for (const e of entries) {
		if (consumed.has(e.key)) continue
		const pinText = e.key.trim().replace(/^(\/tikz\/)?circuitikz\//, "")
		if (symbol?.pinLabels && isPinText(symbol.pinLabels, pinText) && e.value !== undefined) {
			save.options = { ...save.options, [pinText]: withoutBraces(e.value) }
			consumed.add(e.key)
			continue
		}
		const blockText = blockTextOfOption(e.key, symbol?.texts ?? [], save.type === "node")
		if (blockText && e.value !== undefined) {
			save.options = { ...save.options, [blockText]: withoutBraces(e.value) }
			consumed.add(e.key)
			continue
		}
		const parsed = parseKnownOption(e.key, e.value)
		if (!parsed) continue
		const [key, value] = parsed
		// the options of a node aren't searched in /tikz/circuitikz, so the key has to say it
		const written = e.key.trim().replace(/^\/tikz\//, "")
		if (save.type === "node" && written !== tikzOption(key, value, true).split("=")[0]) continue
		if (!offered.has(key) && !keptAsOption(save, key)) continue
		save.options = { ...save.options, [key]: value }
		ctx.checkKnownNumber(e, "kept it for the export, but it isn't drawn")
		consumed.add(e.key)
	}
}

/** @param pathStyle the name of the component, if it is a path component */
function reportUnconsumedOptions(
	entries: TikzOption[],
	consumed: Set<string>,
	ctx: TransformContext,
	line: number,
	column?: number,
	pathStyle?: string
): void {
	for (const e of entries) {
		if (consumed.has(e.key)) continue
		const val = e.value ? `=${e.value}` : ""
		// CircuiTikZ ignores the general key if the component has its own: the drawing is right without it
		const setting = (["bump b", "distance from node"] as const).find((name) => e.key.trim() === `voltage/${name}`)
		const ownKey = pathStyle && setting && voltageSetting(pathStyle, setting).key
		if (ownKey && ownKey !== e.key.trim()) {
			ctx.collector.info(`Option "${e.key}${val}" has no effect on '${pathStyle}', in CircuiTikZ either.`, {
				line,
				column,
				code: "option-without-effect",
				suggestion: `This component has a key of its own: ${ownKey}.`,
			})
			continue
		}
		// in `to[…]`, a bare color is only for the texts
		const isTextColor = !e.value && styleGroup(e) === "color"
		const hasOtherTexts = entries.some(({ key }) => /^[vi][_^<>]*$/.test(key))
		if (pathStyle && (["draw", "text"].includes(e.key.trim()) || (isTextColor && !hasOtherTexts))) {
			ctx.collector.info(`Option "${e.key}${val}" has no effect on '${pathStyle}', in CircuiTikZ either.`, {
				line,
				column,
				code: "option-without-effect",
				suggestion: "`color=red` colors the symbol, and `\\draw[red]` the whole path with its texts.",
			})
			continue
		}
		ctx.collector.info(
			`Option "${e.key}${val}" was not imported - this property is not yet supported by the importer.`,
			{
				line,
				column,
				code: "unsupported-option",
				suggestion: "You may need to set this property manually after import.",
			}
		)
	}
}

// ------------- a path symbol save-object ------------------------------------------- //

/**
 * The size and the orientation of a path component. `bipoles/length` is its scale: the Designer writes its scale s as
 * `/tikz/circuitikz/bipoles/length=<1.4 s>cm`.
 */
function pathPlacementFromOptions(
	entries: TikzOption[],
	consumed: Set<string>
): { size: number; mirror: boolean; invert: boolean } {
	let size = 1
	let mirror = false
	let invert = false
	for (const o of entries) {
		const k = o.key.trim()
		if (k === "mirror" && !o.value) mirror = true
		else if ((k === "invert" || k === "reversed") && !o.value) invert = true
		else if (/^(\/tikz\/)?(circuitikz\/)?bipoles\/length$/.test(k) && o.value) {
			const d = parseDimension(o.value)
			if (!d) continue
			size = roundTo(convertDimension(d, "cm") / 1.4, 3)
		} else continue
		consumed.add(o.key)
	}
	return { size, mirror, invert }
}

function buildPathSymbolSave(
	hit: SymbolHit,
	start: { x: number; y: number },
	end: { x: number; y: number },
	stmt: DrawStatement,
	ctx: TransformContext,
	poles?: { start?: string; end?: string; key: string },
	/** the color of the path, which the symbol has, too, unless it sets its own */
	pathColor?: string
): SavedComponent {
	// Track which option keys have been consumed so we can report the rest.
	const consumed = new Set<string>()
	if (poles) consumed.add(poles.key)

	// The symbol's own key is always consumed (e.g. "R" in `to[R=1k]`).
	consumed.add(hit.matchedKey)
	if (hit.symbol.id && hit.symbol.id !== hit.matchedKey) {
		consumed.add(hit.symbol.id)
	}

	// The symbol's own options (`box`, `bodydiode`, ...).
	const recognised = symbolOptionsFromEntries(hit.symbol, hit.options, consumed, hit.matchedKey).saved
	const portStyle = ctx.portStyleOption(hit.symbol)
	if (portStyle && !Object.keys(recognised).some((key) => / ports$/.test(key))) recognised[portStyle] = true

	// `name=...` or `n=...`
	let name: string | undefined
	for (const o of hit.options) {
		if ((o.key === "name" || o.key === "n") && o.value) {
			name = o.value
			consumed.add(o.key)
		}
	}

	// Extract the primary label from the "R=1k" idiom (value on the symbol's matched key).
	let primaryLabel: string | undefined
	for (const o of hit.options) {
		if ((o.key === hit.matchedKey || o.key === hit.symbol.id) && o.value) {
			primaryLabel = labelText(o.value)
		}
	}
	// the path styles for nodes, e.g. `inline not=I1`
	if (primaryLabel && !OPTIONS.handlers[`/tikz/${hit.symbol.id}`]?.path?.endsWith("shape")) {
		ctx.collector.info(
			`CircuiTikZ writes "${primaryLabel}" inside of '${hit.symbol.id}' - imported it as the label.`,
			{ line: stmt.line, column: stmt.column, code: "text-as-label" }
		)
	}

	const rotate = hit.options.find((o) => o.key.trim() === "rotate")
	if (rotate) {
		consumed.add(rotate.key)
		// The options of the path (`\draw[R, rotate=30]`) are already in the coordinates. In `to[…]`, TikZ turns the
		// position of the symbol around the origin, but not the symbol, and tears the lead off the start.
		if (hit.source !== stmt.options?.entries && Number(rotate.value) !== 0) {
			ctx.collector.warning(
				`Option "rotate=${rotate.value ?? ""}" of '${hit.symbol.id}' was ignored: ` +
					"the direction of a path component comes from its two points.",
				{
					line: stmt.line,
					column: stmt.column,
					code: "ignored-rotation",
					suggestion: "To turn the component, move one of its points.",
				}
			)
		}
	}

	// Extract voltage, current, label and colours from the option list.
	const voltage = extractVoltageFromOptions(hit.symbol.id, hit.options, consumed, ctx)
	const current = extractCurrentFromOptions(hit.options, consumed, ctx)
	const pathLabel = extractPathLabelFromOptions(hit.options, consumed)
	const inTo = hit.source !== stmt.options?.entries
	const colors = symbolColorsFromOptions(hit.options, consumed, ctx, stmt, inTo)

	// `line width` on the path is the one of the component. In `to[…]` it changes only the symbol, which the Designer
	// (like the manual of CircuiTikZ) sets with the thickness of its class, relative to the line width of the path.
	const pathWidth = lineWidthFromOptions(ctx.withInheritedStyle(stmt.options?.entries ?? []))
	const thicknessOption = thicknessKey("path", hit.symbol.id)
	let thickness = thicknessFromOptions(thicknessOption, hit.options, consumed)
	if (hit.source === stmt.options?.entries) {
		// `\draw[R, line width=1pt]`: these are the options of the path
		lineWidthFromOptions(hit.options, consumed)
	} else if (thicknessOption) {
		const symbolWidth = lineWidthFromOptions(hit.options, consumed)
		const lineWidth = pathWidth ?? DEFAULT_LINE_WIDTH
		if (symbolWidth !== undefined && symbolWidth !== lineWidth && lineWidth > 0) {
			thickness ??= ctx.symbolThickness("path", hit.symbol.id)
			thickness = roundTo((thickness * symbolWidth) / lineWidth, 4)
		}
	}
	if (thickness !== undefined) recognised[thicknessOption] = thickness

	const { size, mirror, invert } = pathPlacementFromOptions(hit.options, consumed)

	// Build the save object.
	const save: any = {
		type: "path",
		id: hit.symbol.id,
		points: [start, end],
	}
	if (Object.keys(recognised).length > 0) save.options = recognised
	if (name) save.name = name

	// Label: prefer the explicit `l=` label if present; fall back to the "R=1k" primary label.
	if (pathLabel) {
		save.label = pathLabel
	} else if (primaryLabel) {
		save.label = { value: primaryLabel }
	}
	if (save.label) {
		const labelColor = save.label.color ?? pathLabelColor(hit.source, stmt, consumed, ctx)
		if (labelColor) save.label.color = labelColor
	}

	// Voltage, current, colours, scale - attach if extracted.
	if (voltage) save.voltage = voltage
	if (current) save.current = current
	const drawColor = colors.drawColor ?? pathColor
	if (drawColor) save.drawColor = drawColor
	if (colors.fillColor) save.fillColor = colors.fillColor
	saveLineWidth(save, pathWidth)
	if (size !== 1) save.scale = size
	if (mirror) save.mirror = true
	if (invert) save.invert = true
	if (poles) save.poles = { start: poles.start, end: poles.end }
	if (current && current.below === undefined && ctx.currentIsBelow(save)) current.below = true
	saveOtherOptions(save, hit.options, consumed, ctx, hit.symbol)

	// Report any options that weren't consumed by any of the above extractors.
	reportUnconsumedOptions(hit.options, consumed, ctx, stmt.line, stmt.column, hit.symbol.id)

	return save as SavedComponent
}

/**
 * `to[short, ...]` / `to[open, ...]` with poles, a name, a label, a current or voltage, or a length.
 *
 * @param color the color of the path. One in `to[…]` doesn't color the line, so it isn't imported.
 */
function buildShortOpenSave(
	kind: "short" | "open",
	entries: TikzOption[],
	start: { x: number; y: number },
	end: { x: number; y: number },
	poles: { start?: string; end?: string; key: string } | undefined,
	color: string | undefined,
	ctx: TransformContext,
	stmt: DrawStatement
): SavedComponent {
	const consumed = new Set<string>()
	for (const e of entries) if (e.key.trim().toLowerCase() === kind) consumed.add(e.key)
	const save: any = { type: "path", id: kind, points: [start, end] }
	saveLineWidth(save, lineWidthFromOptions(ctx.withInheritedStyle(stmt.options?.entries ?? [])))
	if (color) save.drawColor = color
	const name = entries.find((e) => e.key.trim() === "name" && e.value)
	if (name) {
		save.name = name.value
		consumed.add(name.key)
	}
	if (poles) {
		consumed.add(poles.key)
		save.poles = { start: poles.start, end: poles.end }
	}
	const label = extractPathLabelFromOptions(entries, consumed)
	if (label) {
		const labelColor = label.color ?? pathLabelColor(entries, stmt, consumed, ctx)
		save.label = labelColor ? { ...label, color: labelColor } : label
	}
	if (kind === "short") {
		const current = extractCurrentFromOptions(entries, consumed, ctx)
		if (current) save.current = current
	} else {
		const voltage = extractVoltageFromOptions(kind, entries, consumed, ctx)
		if (voltage) save.voltage = voltage
	}
	for (const e of entries) {
		if (/^(\/tikz\/)?(circuitikz\/)?bipoles\/length$/.test(e.key.trim()) && e.value) {
			const d = parseDimension(e.value)
			if (!d) continue
			save.scale = roundTo(convertDimension(d, "cm") / 1.4, 3)
			consumed.add(e.key)
		}
	}
	saveOtherOptions(save, entries, consumed, ctx)
	reportUnconsumedOptions(entries, consumed, ctx, stmt.line, stmt.column, kind)
	return save as SavedComponent
}

// ------------- Shape primitives --------------------------------------------------------- //

/**
 * `(a) rectangle (b)`. The Designer's size includes the outline, which TikZ draws centred on
 * the path, so the outline width is added.
 */
function buildRectangleSave(
	a: { x: number; y: number },
	b: { x: number; y: number },
	strokePx: number
): SavedComponent {
	return {
		type: "rect",
		position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
		size: { x: Math.abs(a.x - b.x) + strokePx, y: Math.abs(a.y - b.y) + strokePx },
	} as unknown as SavedComponent
}

/** `(c) circle (r)` and `(c) ellipse (a and b)`, turned if the coordinates are */
function buildEllipseSave({ center, rx, ry }: PathPart & { kind: "ellipse" }, strokePx: number): SavedComponent {
	const a = Math.hypot(rx.x, rx.y)
	const b = Math.hypot(ry.x, ry.y)
	const save: any = {
		type: "ellipse",
		position: { x: center.x, y: center.y },
		size: { x: 2 * a + strokePx, y: 2 * b + strokePx },
	}
	const rotation = roundTo((Math.atan2(-rx.y, rx.x) * 180) / Math.PI, 6) % 180
	if (rotation && roundTo(a - b, 6) !== 0) save.rotation = rotation
	return save
}

// ===================================================================================== //
// \node and \coordinate statements
// ===================================================================================== //

function transformNode(stmt: NodeStatement, ctx: TransformContext): SavedComponent[] | null {
	// Resolve the coordinate first so it's available both for the output and for the named-point
	// table.
	let pos: { x: number; y: number } | undefined
	if (stmt.at) {
		const abs = coordToAbsolute(stmt.at, ctx, undefined, stmt.line)
		if (abs) pos = abs
	}

	if (stmt.name && pos) ctx.rememberPoint(stmt.name, pos)

	// \coordinate (without a label) is pure bookkeeping - no visible component.
	if (stmt.command === "coordinate") return null

	if (!pos) {
		ctx.collector.warning("A \\node didn't have an 'at (x,y)' position I could understand - skipping it.", {
			line: stmt.line,
			column: stmt.column,
			code: "transform-node-no-pos",
			suggestion: "Write the position as `at (x,y)` with numeric coordinates.",
		})
		return null
	}

	return buildNodeSaves(
		{ options: stmt.options, name: stmt.name, label: stmt.label, line: stmt.line, column: stmt.column },
		pos,
		ctx,
		stmt.chained
	)
}

/** The colour of the text of a node as a hex colour. As in TikZ, the last one of `text=red`, `color=red` and `red` counts. */
function textColorFromOptions(
	entries: TikzOption[],
	consumed: Set<string>,
	ctx: TransformContext,
	where: { line: number; column: number }
): string | undefined {
	let css: string | undefined
	for (const e of ctx.withInheritedStyle(entries)) {
		const k = e.key.trim()
		if (k === "text" && e.value) {
			css = colorOption(e.value, k, ctx, where) ?? css
			consumed.add(e.key)
		} else if (styleGroup(e) === "color") {
			css = tikzColorToCss(e.value ?? k) ?? css
		}
	}
	return css && cssToHex(css)
}

/**
 * The colour of the label of a path component: a bare colour in `to[…]` (`to[R, red, l=$a$]`), or else the one of the
 * texts on the path. `color=red` in `to[…]` is only for the symbol.
 */
function pathLabelColor(
	entries: TikzOption[],
	stmt: DrawStatement,
	consumed: Set<string>,
	ctx: TransformContext
): string | undefined {
	const pathEntries = stmt.options?.entries ?? []
	const colors = entries === pathEntries ? [] : entries.filter((e) => !e.value && styleGroup(e) === "color")
	for (const e of colors) consumed.add(e.key)
	const own = colors.at(-1)
	return own ? cssToHex(tikzColorToCss(own.key.trim())) : textColorFromOptions(pathEntries, consumed, ctx, stmt)
}

/** The text of a rectangle as it is saved */
interface NodeText {
	text: string
	align: string
	justify: string
	fontSize?: string
	color?: string
}

/** The text in a node, with the size, the color and the alignment of its options and of the commands around it */
function nodeText(
	content: string,
	entries: TikzOption[],
	consumed: Set<string>,
	ctx: TransformContext,
	where: { line: number; column: number }
): NodeText {
	const option = (key: string) => entries.findLast((e) => e.key.trim() === key && e.value)
	const isSize = (size: string) => fontSizeEntries.some(({ key }) => key === size)

	const font = option("font")
	let fontSize = font && stripBraces(font.value).replace(/^\\/, "")
	if (font && isSize(fontSize)) consumed.add(font.key)
	else fontSize = undefined
	let color = content ? textColorFromOptions(entries, consumed, ctx, where) : undefined

	// `\small a`, `{\small a}`, `\textcolor{red}{\small a}`: the inner one counts
	let body = content
	for (let before = ""; body !== before;) {
		before = body
		body = stripBraces(body)
		const command = /^\\([A-Za-z]+)\s*/.exec(body)
		if (command && isSize(command[1])) {
			fontSize = command[1]
			body = body.slice(command[0].length)
		}
		const colored = splitTextColor(body)
		if (colored.color) color = cssToHex(colored.color)
		body = colored.body
	}
	// the distance in `a\\[5pt]b`
	const text = unescapeTikzText(body.replace(/\\\\\s*\[\s*-?[\d.]+\s*[a-z]{2}\s*\]/g, "\\\\"))

	// TikZ fits the node to a single line, so its alignment makes no difference. Here the width is only estimated.
	const align = option("align")
	if (align) consumed.add(align.key)
	const isAligned = text.includes("\n") && ["left", "right", "justify"].includes(align?.value.trim())
	return {
		text,
		align: isAligned ? align.value.trim() : "center",
		justify: "center",
		...(fontSize && fontSize !== DEFAULT_FONT_SIZE && { fontSize }),
		...(color && { color }),
	}
}

interface NodeSpec {
	options: TikzOptionList | undefined
	name: string | undefined
	label: string | undefined
	line: number
	column: number
}

/** Options that place a node along its path segment; resolvePathElements has already used them. */
const PATH_POSITION_KEYS = new Set([
	"at start",
	"very near start",
	"near start",
	"midway",
	"near end",
	"very near end",
	"at end",
	"pos",
])

/**
 * Save objects for one node and the nodes chained after it
 * (`\node[...](N1) at (..){} node[anchor=north] at (N1.west){$a$} ...;`). A chained node that is
 * the first one's label (the way the Designer exports labels) or a shape's text box becomes part
 * of that component; any other chained node is a component of its own.
 */
function buildNodeSaves(
	spec: NodeSpec,
	pos: { x: number; y: number },
	ctx: TransformContext,
	chained: TikzPathEmbeddedNode[]
): SavedComponent[] {
	const main = buildMainNodeSave(spec, pos, ctx)
	const out: SavedComponent[] = [main.save as SavedComponent, ...main.extra]
	let labelTaken = false
	let textTaken = false
	for (const el of chained) {
		if (!labelTaken && spec.name) {
			const label = labelFromNode(el, { name: spec.name }, ctx)
			if (label) {
				main.save.label = label
				labelTaken = true
				continue
			}
		}
		if (main.textBox && !textTaken) {
			const text = textFromNode(el, main.strokeWidthPt)
			if (text) {
				text.color ??= textColorFromOptions([], new Set(), ctx, el)
				if (!text.color) delete text.color
				main.save.text = text
				textTaken = true
				if (main.minCm) refineTextBoxSize(main.save, el, main.strokeWidthPt, main.minCm)
				continue
			}
		}
		const at = el.at ? coordToAbsolute(el.at, ctx, undefined, el.line) : pos
		if (!at) continue
		if (el.name) ctx.rememberPoint(el.name, at)
		if (el.command === "coordinate") continue
		out.push(
			...buildNodeSaves(
				{ options: el.options, name: el.name, label: el.label, line: el.line, column: el.column },
				at,
				ctx,
				[]
			)
		)
	}
	return out
}

/** The component a single node stands for: a symbol, a rectangle / ellipse shape, or a text box. */
function buildMainNodeSave(
	spec: NodeSpec,
	pos: { x: number; y: number },
	ctx: TransformContext
): {
	save: any
	extra: SavedComponent[]
	textBox: boolean
	strokeWidthPt: number
	minCm?: { w: number; h: number }
} {
	const entries = expandLists(spec.options?.entries ?? [])
	const where = { line: spec.line, column: spec.column }
	const consumed = new Set<string>()
	for (const e of entries) if (PATH_POSITION_KEYS.has(e.key.trim())) consumed.add(e.key)

	// Did the user tag it with a node-symbol name?
	const hit = entries.length > 0 ? findSymbolInOptions(entries, ctx, true) : null
	if (hit) {
		consumed.add(hit.matchedKey)
		if (hit.symbol.id && hit.symbol.id !== hit.matchedKey) consumed.add(hit.symbol.id)
		const { drawn: options, saved: savedOptions } = symbolOptionsFromEntries(
			hit.symbol,
			entries,
			consumed,
			hit.matchedKey
		)
		const shape = nodeShape(entries, ctx, consumed, true)
		const placement = placementFromOptions(entries, ctx, where)
		for (const k of placement.keys) consumed.add(k)
		const anchors = symbolAnchors(hit.symbol, options, shape)
		const at = placeNode(pos, placement, anchors, ctx, where)

		const save: any = { type: "node", id: hit.symbol.id, position: at }
		if (Object.keys(savedOptions).length > 0) save.options = savedOptions
		if (spec.name) save.name = spec.name
		if (shape.rotation) save.rotation = shape.rotation
		if (shape.scale.x !== 1 || shape.scale.y !== 1) save.scale = shape.scale
		for (const e of entries) {
			if (e.key.trim() === "circuitikz/diode/full" && !e.value) {
				save.options = { ...save.options, "diode/full": true }
				consumed.add(e.key)
			}
		}
		// `vcc=5V` is `vcc` with the text 5V
		const supply = entries.find((e) => e.key === hit.matchedKey && /^v(cc|dd|ee|ss)$/.test(e.key))?.value
		if (supply) save.label = { value: labelText(supply) }
		const styled = ctx.withInheritedStyle(entries)
		Object.assign(save, symbolColorsFromOptions(styled, consumed, ctx, where))
		saveLineWidth(save, lineWidthFromOptions(styled, consumed))
		const thicknessOption = thicknessKey("node", hit.symbol.id)
		const thickness = thicknessFromOptions(thicknessOption, entries, consumed)
		if (thickness !== undefined) save.options = { ...save.options, [thicknessOption]: thickness }
		if (spec.name) {
			ctx.rememberPoint(spec.name, at)
			ctx.rememberAnchors(spec.name, at, anchors)
		}
		if (labelText(spec.label ?? "")) save.label = { value: labelText(spec.label) }
		const textColor = save.label && textColorFromOptions(entries, consumed, ctx, where)
		if (textColor) save.label.color = textColor
		saveOtherOptions(save, entries, consumed, ctx, hit.symbol)
		reportUnconsumedOptions(entries, consumed, ctx, spec.line, spec.column)
		return { save, extra: [], textBox: false, strokeWidthPt: 0 }
	}

	// TikZ's default node shape is a rectangle: `\node[draw, fill=yellow] {text}` is a box.
	const boxed = drawsBorder(entries) || entries.some((e) => e.key.trim() === "fill" && e.value?.trim() !== "none")
	const shapeKind = nodeShapeKind(entries, consumed) ?? (boxed ? "rect" : undefined)
	if (shapeKind) return buildShapeNodeSave(spec, shapeKind, pos, ctx, consumed)

	// Fall-back: a plain node with a label renders as a rectangle with text.
	const textContent = spec.label ?? ""

	// Options which are neither placement nor (with a text) styling probably name a symbol that we don't have. A
	// `[draw]`/shape box is deliberate. (reviewer: imports must never fail silently.)
	const hasText = textContent.trim().length > 0
	const isDeliberateBox = entries.some((e) => ["draw", "fill"].includes(e.key.trim().toLowerCase()))
	// Placement and shifts (anchor=west, above, xshift=2mm) don't name a symbol.
	const placementKeys = placementFromOptions(entries, undefined, where).keys
	const others = entries.filter((e) => !placementKeys.has(e.key) && !consumed.has(e.key))
	const unknown = unknownNodeStyle(others)
	if (hasText && unknown) {
		ctx.collector.warning(
			`I don't recognise the node symbol or style '${unknown}' - importing only the node's text.`,
			{
				...where,
				code: "transform-unknown-node-symbol",
				suggestion: UNKNOWN_SYMBOL_SUGGESTION,
			}
		)
	} else if (!hasText && !isDeliberateBox && others.length > 0) {
		const key = unknown ?? (others[0].key.trim() || "?")
		ctx.collector.warning(
			`I don't recognise the node symbol '${key}' - importing it as an empty text box instead.`,
			{ ...where, code: "transform-unknown-node-symbol", suggestion: UNKNOWN_SYMBOL_SUGGESTION }
		)
	}

	const shape = nodeShape(entries, ctx, consumed)
	const text = scaledText(nodeText(textContent, entries, consumed, ctx, where), Math.abs(shape.scale.y))
	const size = estimateTextSize(text)
	const isDrawn = drawsBorder(entries)
	const anchors = shapeAnchors(size, shape.rotation, false, isDrawn ? size : textBorderSize(text))
	const at = placeNode(pos, placementFromOptions(entries, ctx, where), anchors, ctx, where)
	const save: any = {
		type: "rect",
		position: at,
		size,
	}
	if (shape.rotation) save.rotation = shape.rotation
	if (spec.name) {
		save.name = spec.name
		ctx.rememberPoint(spec.name, at)
		ctx.rememberAnchors(spec.name, at, anchors)
	}
	if (textContent.length > 0) {
		save.text = text
	}
	// A TikZ node only gets a border with `draw`; a plain `\node {text}` is just text.
	if (!isDrawn) save.stroke = { opacity: 0 }
	if (hasText) {
		const withoutEffect = (e: TikzOption) =>
			NODE_STYLE_FLAGS.has(e.key.trim()) ||
			/^((inner|outer) [xy]?sep|minimum (size|width|height))$/.test(e.key.trim()) ||
			["width", "dash", "corners", "arrows", "color", "draw", "fill"].includes(styleGroup(e))
		const rest = others.filter((e) => !withoutEffect(e) && (e.value?.trim() ?? e.key.trim()) !== unknown)
		reportUnconsumedOptions(rest, consumed, ctx, spec.line, spec.column)
	}
	return { save, extra: [], textBox: false, strokeWidthPt: 0 }
}

const UNKNOWN_SYMBOL_SUGGESTION =
	"Check the spelling, or use a supported node symbol (transistors, grounds, sources - see the Help tab)."

/** TikZ options without a value that only style or place a node, besides colours, line widths and dashes */
const NODE_STYLE_FLAGS = new Set([
	"draw",
	"fill",
	"text",
	"sloped",
	"auto",
	"swap",
	"allow upside down",
	"transform shape",
	"overlay",
	"rounded corners",
	"sharp corners",
	"transparent",
	"ultra nearly transparent",
	"very nearly transparent",
	"nearly transparent",
	"semitransparent",
	"nearly opaque",
	"very nearly opaque",
	"ultra nearly opaque",
	"opaque",
])

/** The first option that can name a symbol or a style of the user: `dipchip`, `shape=dipchip`, but not `red` or `thick` */
function unknownNodeStyle(entries: TikzOption[]): string | undefined {
	for (const e of entries) {
		const key = e.key.trim()
		const value = e.value?.trim()
		if (key === "shape" && value) return value
		if (!key || value || NODE_STYLE_FLAGS.has(key)) continue
		if (Object.hasOwn(WIDTH_KEYWORDS, key) || Object.hasOwn(DASH_KEYWORDS, key)) continue
		// a mixture is a colour, even if its names are unknown
		if (key.includes("!") || tikzColorToCss(key)) continue
		return key
	}
	return undefined
}

/** `shape=rectangle`, `circle`, `ellipse`, ... - the TikZ node shapes the Designer has. */
function nodeShapeKind(entries: TikzOption[], consumed: Set<string>): "rect" | "circle" | "ellipse" | undefined {
	for (const e of entries) {
		const k = e.key.trim()
		const name =
			k === "shape" ? e.value?.trim()
			: e.value ? undefined
			: k
		const kind =
			name === "rectangle" ? "rect"
			: name === "circle" ? "circle"
			: name === "ellipse" ? "ellipse"
			: undefined
		if (kind) {
			consumed.add(e.key)
			return kind
		}
	}
	return undefined
}

/**
 * A rectangle or ellipse node, the way the Designer exports them:
 * `\node[shape=rectangle, draw, line width=1pt, minimum width=2cm, minimum height=1cm] at (x, y){};`.
 * The Designer's size includes the outline, TikZ's minimum size doesn't.
 */
function buildShapeNodeSave(
	spec: NodeSpec,
	kind: "rect" | "circle" | "ellipse",
	pos: { x: number; y: number },
	ctx: TransformContext,
	consumed: Set<string>
): {
	save: any
	extra: SavedComponent[]
	textBox: boolean
	strokeWidthPt: number
	minCm?: { w: number; h: number }
} {
	const entries = spec.options?.entries ?? []
	const where = { line: spec.line, column: spec.column }
	const drawn = drawsBorder(entries)
	const filled = entries.some((e) => e.key.trim() === "fill" && !e.value)
	const styled = ctx.withInheritedStyle(entries, filled)
	const stroke = extractStrokeFromOptions(styled, drawn, consumed, ctx, where)
	// An outline that isn't drawn keeps the Designer's default 1pt width.
	const strokeWidthPt = drawn ? parseFloat(stroke.width ?? "0.4") : 1
	const strokePx = convertDimension({ value: strokeWidthPt, unit: "pt" }, "px")
	const fill = extractFillFromOptions(styled, consumed, ctx, where)

	const dimension = (key: string) => {
		const e = entries.find((o) => o.key.trim() === key)
		const d = parseDimension(e?.value)
		if (!e || !d) return undefined
		consumed.add(e.key)
		return convertDimension(d, "px")
	}
	const shape = nodeShape(entries, ctx, consumed)
	// the Designer's boxes have no scale of their own
	const [scaleX, scaleY] = [Math.abs(shape.scale.x), Math.abs(shape.scale.y)]
	const minSize = dimension("minimum size")
	const minW = dimension("minimum width") ?? minSize
	const minH = dimension("minimum height") ?? minSize

	const content = spec.label?.trim() ?? ""
	const text = scaledText(nodeText(content, entries, consumed, ctx, where), scaleY)
	const textSize = estimateTextSize(text)
	let size: { x: number; y: number }
	if (kind === "circle") {
		const d = minW ?? minH
		const textD = Math.max(textSize.x, textSize.y)
		size = { x: (d * scaleX || textD) + strokePx, y: (d * scaleY || textD) + strokePx }
	} else {
		size = { x: (minW * scaleX || textSize.x) + strokePx, y: (minH * scaleY || textSize.y) + strokePx }
	}
	size = { x: roundTo(size.x, 3), y: roundTo(size.y, 3) }

	const anchors = shapeAnchors(size, shape.rotation, kind !== "rect")
	const placement = placementFromOptions(entries, ctx, where)
	for (const k of placement.keys) consumed.add(k)
	const at = placeNode(pos, placement, anchors, ctx, where)

	const save: any = { type: kind === "rect" ? "rect" : "ellipse", position: at, size }
	if (spec.name) save.name = spec.name
	if (shape.rotation) save.rotation = shape.rotation
	save.stroke = stroke
	if (fill) save.fill = fill
	if (kind === "rect") {
		const corners = roundedCornersFromOptions(styled, consumed)
		if (corners) save.roundedCorners = corners
	}
	if (spec.name) {
		ctx.rememberPoint(spec.name, at)
		ctx.rememberAnchors(spec.name, at, anchors)
	}

	// Text written inside the node itself (hand-written TikZ; the Designer exports text as a chained node).
	const extra: SavedComponent[] = []
	if (content.length > 0) {
		if (kind === "rect") save.text = text
		else
			extra.push({
				type: "rect",
				position: at,
				size: textSize,
				stroke: { opacity: 0 },
				text,
			} as unknown as SavedComponent)
	}

	reportUnconsumedOptions(entries, consumed, ctx, spec.line, spec.column)
	const minCm =
		minW !== undefined && minH !== undefined ?
			{ w: roundTo(minW / CM_TO_PX, 6), h: roundTo(minH / CM_TO_PX, 6) }
		:	undefined
	return { save, extra, textBox: kind === "rect", strokeWidthPt, minCm }
}

/**
 * The exported position, minimum width and height are rounded to 0.001cm, and so is the text
 * box's position, which depends on all of them. Pick a position and size within the rounding of
 * each, so that exporting again writes the same numbers.
 */
function refineTextBoxSize(
	save: any,
	el: TikzPathEmbeddedNode,
	strokeWidthPt: number,
	minCm: { w: number; h: number }
): void {
	const at = el.at
	if (!at || at.kind !== "xy" || at.shift || (at.xUnit ?? "cm") !== "cm" || (at.yUnit ?? "cm") !== "cm") return
	const anchorName = el.options?.entries.find((e) => e.key.trim() === "anchor")?.value?.trim()
	const dir = DIRECTIONS.find((d) => d.name === (anchorName ?? "center"))?.direction
	if (!dir) return
	const r3 = (v: number) => Math.round(v * 1000) / 1000
	const strokeCm = convertDimension({ value: strokeWidthPt, unit: "pt" }, "cm")
	const cx0 = r3(save.position.x / CM_TO_PX)
	const cy0 = r3(-save.position.y / CM_TO_PX)
	const rotation = save.rotation ?? 0
	// `text width` = width - 2 inner sep, both as exported.
	const textWidth = parseDimension(el.options?.entries.find((e) => e.key.trim() === "text width")?.value)
	const innerSep = parseDimension(el.options?.entries.find((e) => e.key.trim() === "inner sep")?.value)
	const twCm = textWidth ? convertDimension(textWidth, "cm") : undefined
	const sepCm = innerSep ? convertDimension(innerSep, "cm") : 0
	const steps = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => k * 0.0001)
	// A zero keeps its sign in the export ("-0"), so it may only move to the same side.
	const keepsSign = (c0: number, o: number) => c0 !== 0 || o === 0 || (Object.is(c0, -0) ? o < 0 : o > 0)
	const valid: number[][] = []
	for (const ox of steps.filter((o) => keepsSign(cx0, o)))
		for (const oy of steps.filter((o) => keepsSign(cy0, o)))
			for (const ow of steps)
				for (const oh of steps) {
					const [cx, cy, w, h] = [cx0 + ox, cy0 + oy, minCm.w + ow, minCm.h + oh]
					if (twCm !== undefined && r3(w + strokeCm - 2 * sepCm) !== r3(twCm)) continue
					const [dx, dy] = rotateYDown((dir.x * (w + strokeCm)) / 2, (dir.y * (h + strokeCm)) / 2, rotation)
					if (r3(cx + dx) === at.x && r3(cy - dy) === at.y) valid.push([cx, cy, w, h])
				}
	if (valid.length === 0) return
	// The valid point nearest the middle of all valid points is furthest from the rounding edges.
	const mid = [0, 1, 2, 3].map((k) => valid.reduce((sum, v) => sum + v[k], 0) / valid.length)
	const dist = (v: number[]) => v.reduce((sum, x, k) => sum + (x - mid[k]) ** 2, 0)
	const [cx, cy, w, h] = valid.reduce((best, v) => (dist(v) < dist(best) ? v : best))
	save.position = { x: cx * CM_TO_PX, y: -cy * CM_TO_PX + 0 }
	save.size = { x: (w + strokeCm) * CM_TO_PX, y: (h + strokeCm) * CM_TO_PX }
}

/**
 * The Designer's label of a component, exported as a chained node:
 * `node[anchor=north] at ([yshift=-0.64cm]N1.west){\textcolor{...}{$a$}}`. The anchor, the
 * position on the component, the distance (the shift) and the colour come back as they were.
 * Returns undefined for any node that isn't such a label.
 *
 * `owner.name` is the component's name for `(N1.west)` references; polygons are referenced by
 * a point, which `owner.positionOf` turns into a label position.
 */
function labelFromNode(
	el: TikzPathEmbeddedNode,
	owner: { name?: string; positionOf?: (p: { x: number; y: number }) => string | undefined },
	ctx: TransformContext
): any | undefined {
	if (el.command !== "node" || el.name || !el.at || el.label === undefined) return undefined
	const entries = el.options?.entries ?? []
	if (entries.length !== 1 || entries[0].key.trim() !== "anchor" || !entries[0].value) return undefined
	const anchorName = entries[0].value.trim().replace(/\s+/g, " ")
	const anchor = DIRECTIONS.find((d) => d.name === anchorName)
	if (!anchor) return undefined
	const { color, body } = splitTextColor(el.label)
	const value = labelText(body)
	if (!value) return undefined

	let position: string | undefined
	if (el.at.kind === "named") {
		if (!owner.name || el.at.name !== owner.name) return undefined
		const a = el.at.anchor?.trim().replace(/\s+/g, " ")
		if (a && a !== "text") {
			const dir = DIRECTIONS.find((d) => d.name === a)
			if (!dir) return undefined
			position = dir.key
		}
	} else if (el.at.kind === "xy" && owner.positionOf) {
		const base = coordToAbsolute({ ...el.at, shift: undefined }, ctx, undefined, el.line)
		const key = base && owner.positionOf(base)
		if (!key) return undefined
		position = key === "default" ? undefined : key
	} else {
		return undefined
	}

	// The shift moves the label away from its anchor by the label distance.
	let sx = 0
	let sy = 0
	for (const e of el.at.shift ?? []) {
		const d = parseDimension(e.value)
		const k = e.key.trim()
		if (!d || (k !== "xshift" && k !== "yshift")) return undefined
		if (k === "xshift") sx = convertDimension(d, "cm")
		else sy = convertDimension(d, "cm")
	}
	const dir = anchor.direction
	const dist =
		dir.x !== 0 ? -sx / dir.x
		: dir.y !== 0 ? sy / dir.y
		: 0

	const label: any = { value, anchor: anchor.key, relativeToComponent: true }
	if (position) label.position = position
	const distance = roundTo(dist + 0.12, 6)
	if (Math.abs(distance - 0.12) > 1e-9) label.distance = distance + "cm"
	const labelColor = color ? cssToHex(color) : textColorFromOptions([], new Set(), ctx, el)
	if (labelColor) label.color = labelColor
	return label
}

/**
 * A rectangle's text box, exported as a chained node:
 * `node[anchor=north west, align=left, text width=3cm, inner sep=6pt, font=\large] at (..){text}`.
 */
function textFromNode(el: TikzPathEmbeddedNode, strokeWidthPt: number): any | undefined {
	if (el.command !== "node" || el.name || el.label === undefined) return undefined
	const entries = el.options?.entries ?? []
	const get = (k: string) => entries.find((e) => e.key.trim() === k)?.value?.trim()
	const allowed = new Set(["anchor", "align", "text width", "inner sep", "font", "rotate"])
	if (entries.some((e) => !allowed.has(e.key.trim()))) return undefined
	const align = get("align") ?? ""
	if (!["left", "center", "right", "justify"].includes(align)) return undefined
	const anchor = DIRECTIONS.find((d) => d.name === (get("anchor") ?? "center"))
	const justify = (anchor?.direction.y ?? 0) + 0

	const { color, body } = splitTextColor(el.label)
	const text: any = { text: unescapeTikzText(body) }
	if (align !== "left") text.align = align
	if (justify !== -1) text.justify = justify ? "end" : "center"
	const font = get("font")?.replace(/^\\/, "")
	if (font && fontSizeEntries.some((f) => f.key === font)) text.fontSize = font
	const sep = parseDimension(get("inner sep"))
	if (sep) {
		const v = roundTo(convertDimension(sep, "pt") - strokeWidthPt, 6)
		if (v !== 5) text.innerSep = v + "pt"
	}
	if (color) text.color = cssToHex(color)
	return text
}

const ROTARY_ARROWS: Record<string, string> = { "-": "none", "<-": "ccw", "->": "cw", "<->": "both" }

/**
 * CircuiTikZ's short way to write a rotary switch, with the options that it stands for: `rotary switch <-=8 in 120 wiper 40`
 * has 8 positions in 120 degrees to both sides, and an arrow. Undefined if it is something else.
 */
function expandRotarySwitch(e: TikzOption): TikzOption[] | undefined {
	const match = /^rotary switch(?: (-|<-|->|<->))?$/.exec(e.key.trim().replace(/\s+/g, " "))
	if (!match) return undefined
	const arrow = match[1]
	const shape = { ...e, key: "rotaryswitch", value: undefined }
	const text = (e.value ?? "5 in 60 wiper 20").trim().replace(/^\{(.*)\}$/s, "$1")
	const numbers = /^([^a-z]+)in([^a-z]+)wiper([^a-z]+)$/.exec(text)?.slice(1)
	// what can't be read is reported
	if (!numbers) return [shape, e]
	const options = Object.entries({ channels: numbers[0], angle: numbers[1], wiper: numbers[2] })
	if (arrow) options.push(["arrow", ROTARY_ARROWS[arrow]])
	return [
		shape,
		...options.map(([key, value]) => ({ ...e, key: `circuitikz/multipoles/rotary/${key}`, value: value.trim() })),
	]
}

/** CircuiTikZ's short ways to write a seven segment display: `seven segment val=A dot off box on`, `seven segment bits=…` */
function expandSevenSegments(e: TikzOption): TikzOption[] | undefined {
	const kind = /^seven segment (val|bits)$/.exec(e.key.trim().replace(/\s+/g, " "))?.[1]
	if (!kind) return undefined
	const shape = { ...e, key: "bare7seg", value: undefined }
	const text = (e.value ?? "").trim().replace(/^\{(.*)\}$/s, "$1")
	const [, digit, dot, box] = /^(.*?)dot(.*?)box(.*)$/s.exec(text)?.map((part) => part.trim()) ?? []
	const isKnown =
		(kind === "bits" ? /^[01]{7}$/ : /^(\d|1[0-5]|[a-fA-F]|-)$/).test(digit) &&
		/^(none|empty|off|on)$/.test(dot) &&
		/^(off|on)$/.test(box)
	// what can't be read is reported
	if (!isKnown) return [shape, e]
	// the panel has the digits like CircuiTikZ draws them: 10 and a are A
	const value =
		kind === "bits" ? digit
		: /^\d\d$/.test(digit) ? "ABCDEF"[Number(digit) - 10]
		: digit.toUpperCase()
	const options = Object.entries({ [kind === "bits" ? "bits" : "value"]: value, dot, box })
	return [shape, ...options.map(([key, value]) => ({ ...e, key: `circuitikz/seven seg/${key}`, value }))]
}

/** Replaces lists of other keys by these: `muxdemux def={NL=2}` by `circuitikz/multipoles/muxdemux/NL=2` */
function expandLists(entries: TikzOption[]): TikzOption[] {
	return entries.flatMap((e) => {
		const rotarySwitch = expandRotarySwitch(e)
		if (rotarySwitch) return rotarySwitch
		const sevenSegments = expandSevenSegments(e)
		if (sevenSegments) return sevenSegments
		const list = OPTIONS.handlers[`/tikz/${e.key.trim()}`]?.list
		if (list === undefined || !e.value) return [e]
		const items = splitOptions(e.value.trim().replace(/^\{(.*)\}$/s, "$1"))
		return items.map(([key, value]) => ({ ...e, key: `${list.replace("/tikz/", "")}/${key}`, value }))
	})
}

/** What `pinsOf` needs */
const namesOf = (options: LibraryOption[]) => options.map(({ name }) => name)

/** The number of the symbol that an option sets, with its value: `num pins=12`, `circuitikz/blocks/gridnode/gridlines=3` */
function numberFromOption(symbol: LibraryComponent, e: TikzOption): [string, number] | undefined {
	const written = e.key
		.trim()
		.replace(/\s+/g, " ")
		.replace(/^\/tikz\//, "")
	// a key with another name that only sets the number: `external pins width`
	const sets = OPTIONS.handlers[`/tikz/${written}`]?.set ?? {}
	const number = symbol.numbers?.find(
		({ key, name, list }) =>
			written === tikzOption(key, 0, true).split("=")[0] ||
			written === `circuitikz/${key}` ||
			sets[key] === "#1" ||
			(name !== undefined && !list && (written === name || written === `circuitikz/${name}`))
	)
	const parsed = number && parseKnownOption(number.key, e.value)
	return typeof parsed?.[1] === "number" ? [parsed[0], parsed[1]] : undefined
}

/**
 * The options of the symbol (`bodydiode`, `circuitikz/quadpoles style=inline`, ...) among a node's or path's options,
 * also an on/off option that is switched off (`nobodydiode`, `tr circle=false`), and its numbers (`num pins=12`).
 * `drawn` has the ones that are on and the numbers.
 */
function symbolOptionsFromEntries(
	symbol: LibraryComponent,
	entries: TikzOption[],
	consumed: Set<string>,
	matchedKey: string
): { drawn: LibraryOption[]; saved: SavedOptions } {
	const norm = (s: string) =>
		s
			.replace(/\s*=\s*/g, "=")
			.replace(/\s+/g, " ")
			.trim()
			// CircuiTikZ has two names for the same option
			.replace(/^boxed(?= only$|$)/, "box")
			// its default
			.replace(/^oo upper winding$/, "oo upper winding=0.7")
	const text = (e: TikzOption) => norm(e.value ? `${e.key}=${e.value}` : e.key)
	const all = [...symbol.options, ...symbol.choices.flatMap((e) => e.options)]
	/** `nobase` and `nogate` do the same, the Designer offers the one that fits the transistor */
	const isNoGate = (name: string) => name === "nogate" || name === "nobase"
	/** How an option that is off is written, with and without "circuitikz/" */
	const offTexts = (option: LibraryOption): string[] => {
		const off = offValue(option.name)
		if (off === undefined) return []
		const [key, value] = switchedOption(parseOption(option.name)[0], off)
		const written = norm(value === true ? key : `${key}=${value}`)
		return [written, "circuitikz/" + written]
	}
	const drawn: LibraryOption[] = []
	const saved: SavedOptions = {}
	for (const e of entries) {
		if (e.key === matchedKey || e.key === symbol.id) continue
		const on = all.find((o) => norm(o.name) === text(e) || (isNoGate(o.name) && isNoGate(text(e))))
		const off = on ? undefined : all.find((o) => offTexts(o).includes(text(e)))
		if (on) {
			drawn.push(on)
			const [key, value] = parseOption(on.name)
			saved[key] = value
		} else if (off) {
			saved[parseOption(off.name)[0]] = offValue(off.name)
		} else {
			const number = numberFromOption(symbol, e)
			if (!number) continue
			drawn.push({ name: `/tikz/circuitikz/${number[0]}=${number[1]}` })
			saved[number[0]] = number[1]
		}
		consumed.add(e.key)
	}
	return { drawn, saved }
}

/**
 * Rotation and scale of a node: its own `rotate` / `scale` / `xscale` / `yscale` options, plus
 * the enclosing scale and rotation when `transform shape` is on.
 */
function nodeShape(
	entries: TikzOption[],
	ctx: TransformContext,
	consumed: Set<string>,
	/** Symbols can be flipped; shapes are rotated instead. */
	symbol = false
): { rotation: number; scale: { x: number; y: number } } {
	const inherited = ctx.shapeTransform()
	let rotation = inherited.rotation
	let sx = inherited.scale
	let sy = inherited.scale
	const own = numericOption(entries, ctx, "rotate") ?? numericOption(entries, ctx, "rotation")
	if (own !== undefined) {
		// TikZ applies them in this order: what is mirrored before it is turned turns the other way round
		const before = entries.slice(
			0,
			entries.findIndex(({ key }) => key === "rotate" || key === "rotation")
		)
		const isMirrored =
			(numericOption(before, ctx, "xscale") ?? 1) < 0 !== (numericOption(before, ctx, "yscale") ?? 1) < 0
		rotation += isMirrored ? -own : own
		consumed.add("rotate")
		consumed.add("rotation")
	}
	const s = numericOption(entries, ctx, "scale")
	if (s !== undefined && s > 0) {
		sx *= s
		sy *= s
		consumed.add("scale")
	}
	const xs = numericOption(entries, ctx, "xscale")
	if (xs !== undefined && xs !== 0) {
		sx *= xs
		consumed.add("xscale")
	}
	const ys = numericOption(entries, ctx, "yscale")
	if (ys !== undefined && ys !== 0) {
		sy *= ys
		consumed.add("yscale")
	}
	// Flipping both axes is a half turn, and the Designer's export swaps the two forms
	// (simpifyRotationAndScale): a half turn is written as `xscale=-1, yscale=-1`, and a
	// symbol flipped on both axes as `rotate=180`. Undo that swap, so exporting again writes
	// the same options.
	if (sx < 0 && sy < 0) {
		sx = -sx
		sy = -sy
		rotation += 180
	} else if (symbol && Math.abs(rotation) === 180) {
		sx = -sx
		sy = -sy
		rotation = 0
	}
	// Keep numbers from `transform shape` tidy (1e-15 from atan2 is 0); a node's own are kept exactly.
	if (inherited.scale !== 1 || inherited.rotation !== 0) {
		rotation = roundTo(rotation, 6)
		sx = roundTo(sx, 6)
		sy = roundTo(sy, 6)
	}
	return { rotation: rotation + 0, scale: { x: sx, y: sy } }
}

/** True when a node's options ask TikZ to draw its border (`draw`, `draw=red`, ...). */
function drawsBorder(entries: TikzOption[] | undefined): boolean {
	return !!entries?.some((e) => {
		const k = e.key.trim().toLowerCase()
		return k === "draw" && e.value?.trim().toLowerCase() !== "none"
	})
}

// ===================================================================================== //
// Coordinate conversion
// ===================================================================================== //

/**
 * Convert a parsed {@link TikzCoordinate} into Designer pixel space.
 * CircuiTikZ uses centimetres with Y pointing up; Designer uses pixels with Y pointing down.
 *
 * Returns undefined if we can't make sense of the coordinate (e.g. a raw fallback that isn't a
 * recognisable format). That always emits a diagnostic.
 */
function coordToAbsolute(
	coord: TikzCoordinate,
	ctx: TransformContext,
	relativeOrigin: { x: number; y: number } | undefined,
	fallbackLine: number,
	/** A `++(dx,dy)` displacement: scale and rotate it, but don't shift it. */
	asVector = false
): { x: number; y: number } | undefined {
	const p = coordToAbsoluteBase(coord, ctx, relativeOrigin, fallbackLine, asVector)
	return p && coord.shift ? applyCoordShift(p, coord.shift, ctx) : p
}

/** `([xshift=1cm, yshift=-2mm]...)`: move a point by the shifts written inside its coordinate. */
function applyCoordShift(
	p: { x: number; y: number },
	entries: TikzOption[],
	ctx: TransformContext
): { x: number; y: number } {
	let dx = 0
	let dy = 0
	for (const e of entries) {
		const key = e.key.trim()
		const value = e.value?.trim()
		if (!value) continue
		if (key === "xshift" || key === "yshift") {
			const d = dimensionToPx(value, "pt")
			if (d === undefined) {
				ctx.warnAboutNumber(e, "ignored it")
				continue
			}
			if (key === "xshift") dx += d
			else dy += d
		} else if (key === "shift") {
			const v = parseShiftVector(value)
			if (v) {
				dx += v.x
				dy += v.y
			}
		}
	}
	const v = ctx.vectorToDesigner(dx, dy)
	return { x: p.x + v.x + 0, y: p.y + v.y + 0 }
}

function coordToAbsoluteBase(
	coord: TikzCoordinate,
	ctx: TransformContext,
	_relativeOrigin: { x: number; y: number } | undefined,
	fallbackLine: number,
	asVector: boolean
): { x: number; y: number } | undefined {
	// Canvas coordinates go through the current scale / shift / rotate; named ones are already
	// final positions, as in TikZ.
	const canvas = (x: number, yUp: number) => (asVector ? ctx.vectorToDesigner(x, yUp) : ctx.toDesigner(x, yUp))
	switch (coord.kind) {
		case "xy": {
			return canvas(toPixels(coord.x, coord.xUnit ?? "cm"), toPixels(coord.y, coord.yUnit ?? "cm"))
		}
		case "named": {
			const p = ctx.resolveReference(coord.name, coord.anchor, {
				line: coord.line || fallbackLine,
				column: coord.column,
			})
			if (p) return p
			ctx.collector.warning(`Coordinate refers to unknown point '${coord.name}'.`, {
				line: coord.line || fallbackLine,
				column: coord.column,
				code: "transform-coord-named",
				suggestion: "Make sure the name was defined earlier with \\coordinate or \\node.",
			})
			return undefined
		}
		case "polar": {
			const theta = (coord.angle * Math.PI) / 180
			const r = toPixels(coord.radius, coord.radiusUnit ?? "cm")
			return canvas(Math.cos(theta) * r, Math.sin(theta) * r)
		}
		case "intersection": {
			// TikZ's `(A |- B)` / `(A -| B)` shorthand: take x from one named point and y
			// from the other. Emit a targeted warning if either side is unknown so the user
			// sees which name needs to be declared, rather than a generic "couldn't parse".
			const where = { line: coord.line || fallbackLine, column: coord.column }
			const xp = ctx.resolveReference(coord.xFrom, coord.xAnchor, where)
			const yp = ctx.resolveReference(coord.yFrom, coord.yAnchor, where)
			if (!xp || !yp) {
				const missing = [!xp && coord.xFrom, !yp && coord.yFrom].filter(Boolean).join(", ")
				ctx.collector.warning(
					`Intersection coordinate references unknown point${missing.includes(",") ? "s" : ""} '${missing}' - using (0,0) as a fallback.`,
					{
						line: coord.line || fallbackLine,
						column: coord.column,
						code: "transform-coord-intersection",
						suggestion: "Both sides of '|-' / '-|' must be declared earlier with \\coordinate or \\node.",
					}
				)
				return { x: xp?.x ?? 0, y: yp?.y ?? 0 }
			}
			return { x: xp.x, y: yp.y }
		}
		case "raw": {
			ctx.collector.warning(
				`Couldn't parse coordinate '${coord.raw}' - using (0,0) as a fallback so the rest of the path still imports.`,
				{
					line: coord.line || fallbackLine,
					column: coord.column,
					code: "transform-coord-raw",
					suggestion: "Supported forms are (x,y), (angle:radius), and named references like (R1).",
				}
			)
			return { x: 0, y: 0 }
		}
	}
}

const CM_TO_PX = 4800 / 127 // matches impSVGNumber.unitConvertMap.cm.px

function toPixels(value: number, unit: string): number {
	switch (unit) {
		case "cm":
			return value * CM_TO_PX
		case "mm":
			return value * (CM_TO_PX / 10)
		case "in":
			return value * 96
		case "pt":
			return value * (4 / 3)
		case "bp":
			return value * (96 / 72)
		case "em":
			// Rough approximation: 1em ≈ 10pt at default document size.
			return value * 10 * (4 / 3)
		case "ex":
			return value * 5 * (4 / 3)
		case "px":
			return value
		default:
			return value * CM_TO_PX
	}
}

// ===================================================================================== //
// Utility helpers
// ===================================================================================== //

function numericOption(entries: TikzOption[], ctx: TransformContext, key: string): number | undefined {
	for (const e of entries) {
		if (e.key === key && e.value) {
			const n = ctx.readNumber(e)
			if (n !== undefined) return n
		}
	}
	return undefined
}

/** `scale=0.8` of a text as the nearest font size, which is all that the Designer has */
function scaledText(text: NodeText, scale: number): NodeText {
	if (scale === 1) return text
	const wanted = scale * fontSizeOf(text.fontSize ?? DEFAULT_FONT_SIZE, 10)
	const difference = (key: string) => Math.abs(Math.log(fontSizeOf(key, 10) / wanted))
	const fontSize = fontSizeEntries.map(({ key }) => key).sort((a, b) => difference(a) - difference(b))[0]
	return { ...text, fontSize }
}

/**
 * Roughly the size in px of a node around a text in LaTeX, where lines end. The box of the Designer is wider, so that the text
 * surely fits, which isn't visible without an outline.
 */
function textBorderSize({ text, fontSize }: NodeText): Point {
	const lines = text
		.replace(/\\[A-Za-z]+/g, "x")
		.replace(/[${}_^\\]/g, "")
		.split("\n")
	const length = Math.max(...lines.map((line) => line.trim().length))
	const scale = fontSizeOf(fontSize ?? DEFAULT_FONT_SIZE, 10) / 10
	const innerSep = 2 * 3.333
	return {
		x: toPixels(length * 4.8 * scale + innerSep, "pt"),
		y: toPixels((length && 7 + (lines.length - 1) * 12) * scale + innerSep, "pt"),
	}
}

/** Roughly the size in px that a text needs */
function estimateTextSize({ text, fontSize }: NodeText): { x: number; y: number } {
	const lines = text.split("\n")
	const length = Math.max(1, ...lines.map((line) => line.length))
	const scale = fontSize ? Math.max(1, fontSizeOf(fontSize, 10) / 10) : 1
	return {
		x: Math.max(40, Math.min(500, length * 9 * scale)),
		y: 24 * scale + (lines.length - 1) * 16 * scale,
	}
}
