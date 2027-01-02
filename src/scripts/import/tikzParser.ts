import { SUSPICIOUS_NUMBER_HINT, type DiagnosticsCollector } from "./diagnostics.ts"
import { calculate } from "./calculation.ts"
import { stripBraces } from "./tikzStyle.ts"
import { tokenizeTikz } from "./tikzLexer.ts"
import type { TikzToken, TikzTokenType } from "./tikzLexer.ts"

// ===================================================================================== //
// AST node types
// ===================================================================================== //
//
// The AST is deliberately flat and "forgiving" - we parse structure (draws, nodes, options,
// coordinates, operators) but don't enforce semantics. Bad or unrecognised fragments survive
// as `UnknownFragment` or `UnknownStatement` nodes with a note attached, so the transformer can
// either try to recover them or skip them gracefully.
//
// All nodes carry a `line`/`column` where they start in the original source, so diagnostics the
// transformer raises later can still point at the right spot.

export interface TikzDocument {
	statements: TikzStatement[]
	/** The environment options captured from \begin{tikzpicture}[...] if present. */
	environmentOptions: TikzOptionList | undefined
	/** Any \ctikzset{...} statements encountered at the top level, concatenated in order. */
	ctikzsetOptions: TikzOptionList
	/** Any \usetikzlibrary{a,b,c} libraries declared at the top level. */
	usedLibraries: string[]
}

export type TikzStatement =
	| DrawStatement
	| NodeStatement
	| CtikzsetStatement
	| UseTikzLibraryStatement
	| UsePackageStatement
	| BeginTikzPictureStatement
	| EndTikzPictureStatement
	| BeginScopeStatement
	| EndScopeStatement
	| UnknownStatement

export interface BaseNode {
	line: number
	column: number
}

/** `\draw [options] <path elements> ;` - also covers `\path`. */
export interface DrawStatement extends BaseNode {
	kind: "draw"
	/** The command name without the backslash - "draw", "path", "draw*". */
	command: string
	options: TikzOptionList | undefined
	elements: TikzPathElement[]
}

/** `\node [options] (name) at (x,y) {label} ;` */
export interface NodeStatement extends BaseNode {
	kind: "node"
	/** Command name - "node", "coordinate". */
	command: string
	options: TikzOptionList | undefined
	name: string | undefined
	at: TikzCoordinate | undefined
	label: string | undefined
	/** If `\coordinate` or a plain node without a label was used, this is true. */
	labelOmitted: boolean
	/**
	 * Further nodes chained onto the same statement before the ';', e.g. the label in
	 * `\node[nmos](N1) at (0, 0){} node[anchor=west] at (N1.text){$M$};`.
	 */
	chained: TikzPathEmbeddedNode[]
}

/** `\ctikzset{option list}` */
export interface CtikzsetStatement extends BaseNode {
	kind: "ctikzset"
	options: TikzOptionList
}

/** `\usetikzlibrary{a, b}` */
export interface UseTikzLibraryStatement extends BaseNode {
	kind: "usetikzlibrary"
	libraries: string[]
}

/** `\usepackage[options]{circuitikz}` - the package options set styles (american, european, ...). */
export interface UsePackageStatement extends BaseNode {
	kind: "usepackage"
	options: TikzOptionList | undefined
	packages: string[]
}

/** `\begin{tikzpicture}[options]` */
export interface BeginTikzPictureStatement extends BaseNode {
	kind: "begin-tikzpicture"
	/** Environment name: "tikzpicture", "circuitikz", or an unrelated one that is ignored. */
	env: string
	options: TikzOptionList | undefined
}

/** `\end{tikzpicture}` */
export interface EndTikzPictureStatement extends BaseNode {
	kind: "end-tikzpicture"
	env: string
}

/** `\begin{scope}[options]` - its transformations apply until the matching `\end{scope}`. */
export interface BeginScopeStatement extends BaseNode {
	kind: "begin-scope"
	options: TikzOptionList | undefined
}

/** `\end{scope}` */
export interface EndScopeStatement extends BaseNode {
	kind: "end-scope"
}

/** An uninterpreted statement we couldn't match - preserved so the user sees it in diagnostics. */
export interface UnknownStatement extends BaseNode {
	kind: "unknown"
	/** Original source text, trimmed to a reasonable length. */
	source: string
	reason: string
}

// ------------ Path elements ---------------------------------------------------------------- //
//
// A `\draw` statement is a sequence of path elements separated by connectors and terminated by ';'.
// We group them into coordinates, named points (`(name)`), connectors (`--`, `-|`, etc), "to"
// specifiers, embedded nodes (`node[...]{...}` inside a path), and unknown blobs.

export type TikzPathElement =
	| TikzPathCoordinate
	| TikzPathNamedPoint
	| TikzPathConnector
	| TikzPathControlsSegment
	| TikzPathToClause
	| TikzPathEdge
	| TikzPathEmbeddedNode
	| TikzPathCycle
	| TikzPathUnknown

export interface TikzPathCoordinate extends BaseNode {
	kind: "coord"
	/** Present when the source wrote "++" before the coordinate - relative displacement. */
	relative: boolean
	/** `+(1,0)`: relative, and the next relative coordinate starts at the same point */
	isAside?: boolean
	coord: TikzCoordinate
}

export interface TikzPathNamedPoint extends BaseNode {
	kind: "named-point"
	name: string
	/** Optional `.anchor` suffix, e.g. (R1.north). */
	anchor?: string
	/** Options written inside the coordinate, e.g. `([xshift=1cm]R1.north)`. */
	shift?: TikzOption[]
}

/** `cycle` - closes the path back to its first point. */
export interface TikzPathCycle extends BaseNode {
	kind: "cycle"
}

export interface TikzPathConnector extends BaseNode {
	kind: "connector"
	/** Raw operator as written: "--", "-|", "|-", "->", "<-", "<->", "-->". */
	operator: string
}

export interface TikzPathToClause extends BaseNode {
	kind: "to"
	options: TikzOptionList | undefined
}

/** `edge[->] (b)` - a path of its own from the current point, which stays where it is */
export interface TikzPathEdge extends BaseNode {
	kind: "edge"
	options: TikzOptionList | undefined
}

/**
 * `.. controls (c1) and (c2) ..` - a single cubic-Bezier segment. The segment terminates at
 * whatever path coordinate follows the trailing `..`; the parser emits this element with both
 * control points captured, and the transformer joins it with the surrounding coordinates.
 */
export interface TikzPathControlsSegment extends BaseNode {
	kind: "controls"
	c1: TikzCoordinate
	c2: TikzCoordinate
}

export interface TikzPathEmbeddedNode extends BaseNode {
	kind: "embedded-node"
	/** "coordinate" only names the current point; "node" also places something there. */
	command: "node" | "coordinate"
	options: TikzOptionList | undefined
	name: string | undefined
	/** Explicit `at (coord)`; without it the node sits at the current path point. */
	at?: TikzCoordinate
	label: string | undefined
}

export interface TikzPathUnknown extends BaseNode {
	kind: "unknown-element"
	source: string
	reason: string
	/** `circle[radius=1]` */
	options?: TikzOptionList
	/** What is in the parentheses of `circle (1)`, `ellipse (2 and 1)` and `arc (0:90:1)`: not a coordinate */
	argument?: string
}

// ------------ Coordinates & options --------------------------------------------------------- //

/**
 * A coordinate can be numeric (`(x, y)`), named (`(R1)` / `(R1.north)`), or polar (`(90:1cm)`).
 * Unresolvable forms are preserved verbatim as `raw` so the transformer can fall back.
 */
export type TikzCoordinate = (
	| { kind: "xy"; x: number; y: number; xUnit?: string; yUnit?: string; line: number; column: number }
	| { kind: "named"; name: string; anchor?: string; line: number; column: number }
	| { kind: "polar"; angle: number; radius: number; radiusUnit?: string; line: number; column: number }
	/**
	 * TikZ coordinate-intersection shorthand:
	 *   `(A |- B)` → (A.x, B.y)  - vertical-from-A, horizontal-to-B
	 *   `(A -| B)` → (B.x, A.y)  - horizontal-from-A, vertical-to-B
	 * `xFrom` is the named point contributing the x coord, `yFrom` the y.
	 */
	| {
			kind: "intersection"
			xFrom: string
			yFrom: string
			/** Optional anchors on either side, e.g. `(oa.out |- R1.north)`. */
			xAnchor?: string
			yAnchor?: string
			line: number
			column: number
	  }
	| { kind: "raw"; raw: string; line: number; column: number }
) & {
	/** Options written inside the coordinate, e.g. `([xshift=1cm, yshift=-2mm]1, 2)`. */
	shift?: TikzOption[]
}

/**
 * A parsed CircuiTikZ/TikZ option list - the `[...]` bracket section.
 *
 * Options are key/value pairs but most CircuiTikZ component-name tokens are bare keys (no "=")
 * whose value is the empty string. We keep the raw source too so fine-grained things the parser
 * didn't understand can still be displayed back to the user.
 */
export interface TikzOptionList extends BaseNode {
	entries: TikzOption[]
	/** The original text inside the brackets, without surrounding [ and ]. */
	raw: string
}

export interface TikzOption {
	key: string
	value: string | undefined
	line: number
	column: number
}

// ===================================================================================== //
// Parser entry point
// ===================================================================================== //

/**
 * Parse CircuiTikZ source into a {@link TikzDocument}.
 *
 * Error recovery strategy: when a statement fails to parse, we emit a warning + an
 * {@link UnknownStatement} and advance to the next plausible statement boundary
 * (a `;`, a top-level `\draw`/`\node`/`\ctikzset`/`\begin`/`\end`, or EOF). This keeps one bad
 * line from wrecking the whole import.
 */
export function parseTikz(source: string, collector: DiagnosticsCollector): TikzDocument {
	const tokens = tokenizeTikz(source, collector)
	const parser = new TikzParser(tokens, collector)
	return parser.parseDocument()
}

class TikzParser {
	private pos = 0
	private readonly tokens: TikzToken[]
	private readonly collector: DiagnosticsCollector

	constructor(tokens: TikzToken[], collector: DiagnosticsCollector) {
		this.tokens = tokens
		this.collector = collector
	}

	// ------------- Document level ---------------------------------------------------------- //

	parseDocument(): TikzDocument {
		const doc: TikzDocument = {
			statements: [],
			environmentOptions: undefined,
			ctikzsetOptions: { entries: [], raw: "", line: 0, column: 0 },
			usedLibraries: [],
		}

		while (!this.isAtEnd()) {
			// Comments sit anywhere and are harmless.
			if (this.match("COMMENT")) continue

			const startTok = this.peek()
			try {
				const stmt = this.parseStatement()
				if (stmt) {
					doc.statements.push(stmt)
					// Hoist environment-level bookkeeping.
					if (stmt.kind === "begin-tikzpicture" && stmt.options) {
						doc.environmentOptions = stmt.options
					} else if (stmt.kind === "ctikzset") {
						// Aggregate every \ctikzset entry so the transformer has a flat list.
						for (const e of stmt.options.entries) doc.ctikzsetOptions.entries.push(e)
						if (doc.ctikzsetOptions.raw.length > 0 && stmt.options.raw.length > 0) {
							doc.ctikzsetOptions.raw += ", " + stmt.options.raw
						} else if (stmt.options.raw.length > 0) {
							doc.ctikzsetOptions.raw = stmt.options.raw
						}
					} else if (stmt.kind === "usetikzlibrary") {
						for (const lib of stmt.libraries) doc.usedLibraries.push(lib)
					}
				}
			} catch (err) {
				// Any unexpected exception inside statement parsing is recovered here.
				const msg = err instanceof Error ? err.message : String(err)
				this.collector.error("Couldn't parse a statement - skipping to the next one.", {
					line: startTok.line,
					column: startTok.column,
					code: "parse-statement",
					suggestion: "Raw parser message: " + msg,
				})
				doc.statements.push({
					kind: "unknown",
					line: startTok.line,
					column: startTok.column,
					source: this.captureSliceUntilSync(startTok),
					reason: msg,
				})
				this.synchronize()
			}
		}

		return doc
	}

	// ------------- Statement dispatch ------------------------------------------------------ //

	private parseStatement(): TikzStatement | null {
		const tok = this.peek()

		// Top-level \begin{...} and \end{...}.
		if (tok.type === "COMMAND" && tok.parsed?.name === "begin") {
			return this.parseBegin()
		}
		if (tok.type === "COMMAND" && tok.parsed?.name === "end") {
			return this.parseEnd()
		}

		// \ctikzset{...}
		if (tok.type === "COMMAND" && tok.parsed?.name === "ctikzset") {
			return this.parseCtikzset()
		}

		// \usetikzlibrary{...} (also \tikzstyle is ignored for now - covered by UnknownStatement)
		if (tok.type === "COMMAND" && tok.parsed?.name === "usetikzlibrary") {
			return this.parseUseTikzLibrary()
		}

		if (tok.type === "COMMAND" && tok.parsed?.name === "usepackage") {
			return this.parseUsePackage()
		}

		// The rest of a LaTeX document around the picture: noted once each, not a problem.
		if (tok.type === "COMMAND" && PREAMBLE_COMMANDS.has(tok.parsed?.name ?? "")) {
			this.collector.info(`Skipped '\\${tok.parsed?.name}' - only the picture is imported.`, {
				line: tok.line,
				column: tok.column,
				code: "parse-preamble",
			})
			const source = this.captureSliceUntilSync(tok)
			this.synchronize()
			return { kind: "unknown", line: tok.line, column: tok.column, source, reason: "document preamble" }
		}

		// \draw / \path / \draw* / \fill / \filldraw
		if (
			tok.type === "COMMAND" &&
			(tok.parsed?.name === "draw" ||
				tok.parsed?.name === "path" ||
				tok.parsed?.name === "draw*" ||
				tok.parsed?.name === "path*" ||
				tok.parsed?.name === "fill" ||
				tok.parsed?.name === "filldraw")
		) {
			return this.parseDraw()
		}

		// \node / \coordinate
		if (tok.type === "COMMAND" && (tok.parsed?.name === "node" || tok.parsed?.name === "coordinate")) {
			return this.parseNode()
		}

		// Anything else at the top level: consume up to the next `;` or command as an unknown
		// statement. We only warn for COMMANDs (bare identifiers outside statements are usually
		// leftovers from options that were already consumed).
		if (tok.type === "COMMAND") {
			this.collector.warning(
				`I don't know what to do with the command '\\${tok.parsed?.name ?? tok.value}' at the top level - skipping it.`,
				{
					line: tok.line,
					column: tok.column,
					code: "parse-unknown-command",
					suggestion:
						"Only \\draw, \\node, \\coordinate, \\path, \\ctikzset, \\usetikzlibrary, \\begin and \\end are understood. The rest of the circuit will still be imported.",
				}
			)
		}

		const captured = this.captureSliceUntilSync(tok)
		const stmt: UnknownStatement = {
			kind: "unknown",
			line: tok.line,
			column: tok.column,
			source: captured,
			reason: `unrecognised token '${tok.value}'`,
		}
		this.synchronize()
		return stmt
	}

	// ------------- \begin / \end ----------------------------------------------------------- //

	private parseBegin(): BeginTikzPictureStatement | BeginScopeStatement | UnknownStatement {
		const startTok = this.consume("COMMAND", "\\begin") // already verified
		// Expect {name}
		if (!this.check("LBRACE")) return this.unknownFromHere(startTok, "\\begin without a following {environment}")
		this.advance()
		const nameTok = this.peek()
		const envName = nameTok.type === "IDENTIFIER" ? nameTok.value : ""
		if (nameTok.type !== "IDENTIFIER") {
			return this.unknownFromHere(startTok, "\\begin{...} environment name missing or not a plain identifier")
		}
		this.advance()
		if (!this.match("RBRACE")) {
			return this.unknownFromHere(startTok, "\\begin{...} was never closed with a '}'")
		}

		// A scope carries transformations / styles for its body.
		if (envName === "scope") {
			let scopeOptions: TikzOptionList | undefined
			if (this.check("LBRACKET")) scopeOptions = this.parseOptionList()
			return { kind: "begin-scope", options: scopeOptions, line: startTok.line, column: startTok.column }
		}

		// Only tikzpicture/circuitikz are meaningful to us. Anything else becomes an unknown
		// statement so we don't try to treat its body as top-level.
		if (DOCUMENT_ENVIRONMENTS.has(envName)) {
			this.collector.info(`Read the picture inside \\begin{${envName}}.`, {
				line: startTok.line,
				column: startTok.column,
				code: "parse-document-env",
			})
			return {
				kind: "begin-tikzpicture",
				env: envName,
				options: undefined,
				line: startTok.line,
				column: startTok.column,
			}
		}
		if (envName !== "tikzpicture" && envName !== "circuitikz") {
			this.collector.warning(
				`Ignoring environment \\begin{${envName}} - only tikzpicture / circuitikz are understood.`,
				{
					line: startTok.line,
					column: startTok.column,
					code: "parse-unknown-env",
					suggestion:
						"If this environment contains your circuit, unwrap it so the \\draw / \\node statements are at the top level.",
				}
			)
			return {
				kind: "begin-tikzpicture",
				env: envName,
				options: undefined,
				line: startTok.line,
				column: startTok.column,
			}
		}

		// Optional [options].
		let options: TikzOptionList | undefined
		if (this.check("LBRACKET")) {
			options = this.parseOptionList()
		}
		return { kind: "begin-tikzpicture", env: envName, options, line: startTok.line, column: startTok.column }
	}

	private parseEnd(): EndTikzPictureStatement | EndScopeStatement | UnknownStatement {
		const startTok = this.consume("COMMAND", "\\end")
		if (!this.match("LBRACE")) return this.unknownFromHere(startTok, "\\end without a following {environment}")
		const env = this.check("IDENTIFIER") ? this.advance().value : ""
		this.match("RBRACE")
		if (env === "scope") return { kind: "end-scope", line: startTok.line, column: startTok.column }
		return { kind: "end-tikzpicture", env, line: startTok.line, column: startTok.column }
	}

	// ------------- \ctikzset ---------------------------------------------------------------- //

	private parseCtikzset(): CtikzsetStatement | UnknownStatement {
		const startTok = this.consume("COMMAND", "\\ctikzset")
		if (!this.check("LBRACE"))
			return this.unknownFromHere(startTok, "\\ctikzset without a following { option list }")

		// Collect everything up to the matching '}' as one big option list body. \ctikzset uses
		// braces instead of brackets but the body is semantically the same.
		const braceOptions = this.parseBraceOptionList()
		// Optional trailing ';' - some authors write it, most don't.
		this.match("SEMICOLON")
		return {
			kind: "ctikzset",
			line: startTok.line,
			column: startTok.column,
			options: braceOptions,
		}
	}

	// ------------- \usetikzlibrary ---------------------------------------------------------- //

	private parseUsePackage(): UsePackageStatement | UnknownStatement {
		const startTok = this.consume("COMMAND", "\\usepackage")
		let options: TikzOptionList | undefined
		if (this.check("LBRACKET")) options = this.parseOptionList()
		if (!this.match("LBRACE"))
			return this.unknownFromHere(startTok, "\\usepackage without a following { package list }")
		const packages: string[] = []
		while (!this.isAtEnd() && !this.check("RBRACE")) {
			const t = this.advance()
			if (t.type === "IDENTIFIER") packages.push(t.value)
		}
		this.match("RBRACE")
		return { kind: "usepackage", options, packages, line: startTok.line, column: startTok.column }
	}

	private parseUseTikzLibrary(): UseTikzLibraryStatement | UnknownStatement {
		const startTok = this.consume("COMMAND", "\\usetikzlibrary")
		if (!this.match("LBRACE"))
			return this.unknownFromHere(startTok, "\\usetikzlibrary without a following { library list }")
		const libs: string[] = []
		while (!this.isAtEnd() && !this.check("RBRACE")) {
			const t = this.advance()
			if (t.type === "IDENTIFIER") libs.push(t.value)
			// Commas and whitespace (already stripped) are ignored; anything else is also ignored
			// silently - we only care about the names.
		}
		this.match("RBRACE")
		this.match("SEMICOLON")
		return { kind: "usetikzlibrary", libraries: libs, line: startTok.line, column: startTok.column }
	}

	// ------------- \draw / \path ------------------------------------------------------------ //

	private parseDraw(): DrawStatement {
		const cmdTok = this.advance() // COMMAND
		const cmdName = cmdTok.parsed?.name ?? cmdTok.value.replace(/^\\/, "")

		// Optional [options]
		let options: TikzOptionList | undefined
		if (this.check("LBRACKET")) options = this.parseOptionList()

		const elements: TikzPathElement[] = []

		// Parse path elements until ';' or EOF or unexpected top-level command.
		while (!this.isAtEnd() && !this.check("SEMICOLON")) {
			if (this.check("COMMENT")) {
				this.advance()
				continue
			}

			// Terminate early if another top-level statement starts without a `;` - emits a
			// diagnostic but doesn't abort.
			if (this.looksLikeStatementStart()) {
				this.collector.warning(
					"A \\draw statement wasn't ended with ';' - inserting one mentally and moving on.",
					{
						line: this.peek().line,
						column: this.peek().column,
						code: "parse-missing-semicolon",
						suggestion: "Every \\draw / \\node line should end with a ';'.",
					}
				)
				break
			}

			const el = this.parsePathElement()
			if (el) elements.push(el)
		}

		// Consume the terminating ';'.
		this.match("SEMICOLON")

		return {
			kind: "draw",
			command: cmdName,
			options,
			elements,
			line: cmdTok.line,
			column: cmdTok.column,
		}
	}

	/** Whether `+(` is next */
	private isSinglePlus(): boolean {
		return this.check("IDENTIFIER") && this.peek().value === "+" && this.peek(1).type === "LPAREN"
	}

	private parsePathElement(): TikzPathElement | null {
		const tok = this.peek()

		// (coordinate) / (name) / (name.anchor)
		if (tok.type === "LPAREN") {
			return this.parseParenElement()
		}

		// ++(x,y) and +(x,y) - relative coordinates
		if ((tok.type === "OPERATOR" && tok.value === "++") || this.isSinglePlus()) {
			this.advance()
			if (!this.check("LPAREN")) {
				this.collector.warning("Expected '(' after '++'.", {
					line: tok.line,
					column: tok.column,
					code: "parse-rel-coord",
				})
				return null
			}
			const inner = this.parseParenElement()
			if (inner && inner.kind === "coord") {
				inner.relative = true
				if (tok.value === "+") inner.isAside = true
				return inner
			}
			if (inner && inner.kind === "named-point") {
				// CircuiTikZ allows ++(name) semantically; flag it so the transformer can decide.
				this.collector.info(
					"Relative-by-name coordinate ('++(name)') - will be resolved by anchor lookup later.",
					{
						line: tok.line,
						column: tok.column,
						code: "parse-rel-named",
					}
				)
			}
			return inner
		}

		// Path connector operators.
		if (tok.type === "OPERATOR") {
			this.advance()
			return { kind: "connector", operator: tok.value, line: tok.line, column: tok.column }
		}

		// `.. controls (c1) and (c2) ..` - a cubic-Bezier path segment. The trailing `..` is
		// consumed too so the next path element can be the segment endpoint coordinate.
		if (tok.type === "DOTDOT") {
			return this.parseControlsSegment(tok)
		}

		// `to [options]` - the TikZ "to" path-element with optional options. `edge [options]` is written the same way.
		if (tok.type === "IDENTIFIER" && (tok.value === "to" || tok.value === "edge")) {
			this.advance()
			let opts: TikzOptionList | undefined
			if (this.check("LBRACKET")) opts = this.parseOptionList()
			return { kind: tok.value, options: opts, line: tok.line, column: tok.column }
		}

		// Embedded node inside a path: `node [options] (name) {label}`.
		// Both `\node` (COMMAND) and the bare `node` (IDENTIFIER) are legal inside paths -
		// TikZ treats them identically.
		if (tok.type === "COMMAND" && (tok.parsed?.name === "node" || tok.parsed?.name === "coordinate")) {
			return this.parseEmbeddedNode()
		}
		if (tok.type === "IDENTIFIER" && (tok.value === "node" || tok.value === "coordinate")) {
			return this.parseEmbeddedNode()
		}

		// `-- cycle` closes the path.
		if (tok.type === "IDENTIFIER" && tok.value === "cycle") {
			this.advance()
			return { kind: "cycle", line: tok.line, column: tok.column }
		}

		// Bare identifier at path position - probably an option name that escaped its brackets or
		// a keyword we don't model ("rectangle", "circle", etc). Record it as unknown-element so
		// the transformer can decide.
		if (tok.type === "IDENTIFIER") {
			const start = tok.offset
			this.advance()
			// Greedy-collect until the next structural token.
			while (
				!this.isAtEnd() &&
				!this.check("SEMICOLON") &&
				!this.check("LPAREN") &&
				!this.check("LBRACKET") &&
				!(this.peek().type === "OPERATOR") &&
				!this.isSinglePlus() &&
				!(this.check("IDENTIFIER") && ["node", "coordinate"].includes(this.peek().value)) &&
				!(this.peek().type === "COMMAND" && this.looksLikeStatementStart())
			) {
				this.advance()
			}
			const source = this.sourceBetween(start, this.previousEnd())
			const options = this.check("LBRACKET") ? this.parseOptionList() : undefined
			let argument: string | undefined
			if (["circle", "ellipse", "arc"].includes(source.trim()) && this.match("LPAREN")) {
				const argumentStart = this.peek().offset
				while (!this.isAtEnd() && !this.check("RPAREN") && !this.check("SEMICOLON")) this.advance()
				argument = this.sourceBetween(argumentStart, this.previousEnd())
				this.match("RPAREN")
			}
			return {
				kind: "unknown-element",
				source,
				options,
				argument,
				reason: `unrecognised keyword in path`,
				line: tok.line,
				column: tok.column,
			}
		}

		// Anything else: emit info + advance to avoid an infinite loop.
		this.collector.info(`Skipping unexpected token '${tok.value}' inside a \\draw path.`, {
			line: tok.line,
			column: tok.column,
			code: "parse-path-skip",
		})
		this.advance()
		return null
	}

	private parseParenElement(): TikzPathCoordinate | TikzPathNamedPoint | null {
		const open = this.advance() // LPAREN
		// Collect the raw body first - cheaper than trying to parse-then-backtrack on failure.
		const bodyStart = this.pos
		let depth = 1
		while (!this.isAtEnd() && depth > 0) {
			const t = this.peek()
			if (t.type === "LPAREN") depth++
			else if (t.type === "RPAREN") depth--
			if (depth === 0) break
			this.advance()
		}
		let bodyTokens = this.tokens.slice(bodyStart, this.pos)
		this.match("RPAREN")

		// `([xshift=1cm]R1.north)` - options inside the coordinate shift it.
		let shift: TikzOption[] | undefined
		if (bodyTokens[0]?.type === "LBRACKET") {
			let depth = 0
			let close = -1
			for (let k = 0; k < bodyTokens.length; k++) {
				if (bodyTokens[k].type === "LBRACKET") depth++
				else if (bodyTokens[k].type === "RBRACKET" && --depth === 0) {
					close = k
					break
				}
			}
			if (close > 0) {
				shift = splitOptionEntries(bodyTokens.slice(1, close), this.collector.sourceText)
				bodyTokens = bodyTokens.slice(close + 1)
			}
		}
		const element = this.classifyParenBody(bodyTokens, open)
		if (shift && shift.length > 0) {
			if (element.kind === "coord") element.coord.shift = shift
			else element.shift = shift
		}
		return element
	}

	/**
	 * The two numbers of a coordinate, or undefined. LaTeX stops with an error if something that isn't a calculation follows
	 * one (`9x0`), so there is a warning that the number might be wrong.
	 */
	private coordinateNumbers(...parts: [TikzToken[], TikzToken[]]): { value: number; unit?: string }[] | undefined {
		const numbers = parts.map((tokens) => {
			const number = numberFromTokens(tokens)
			if (number?.length === tokens.length) return number
			const result = calculate(stripBraces(this.sourceOfTokens(tokens)))
			return result ? { ...result, length: tokens.length } : number
		})
		if (numbers.includes(undefined)) return undefined
		numbers.forEach(({ value, unit, length }, i) => {
			const tokens = parts[i]
			if (length === tokens.length) return
			this.collector.warning(
				`The number "${this.sourceOfTokens(tokens)}" might not be correct - used ${value}${unit ?? ""}.`,
				{
					line: tokens[0].line,
					column: tokens[0].column,
					code: "suspicious-number",
					suggestion: SUSPICIOUS_NUMBER_HINT,
				}
			)
		})
		return numbers
	}

	private classifyParenBody(bodyTokens: TikzToken[], open: TikzToken): TikzPathCoordinate | TikzPathNamedPoint {
		if (bodyTokens.length === 0) {
			return {
				kind: "coord",
				relative: false,
				coord: { kind: "raw", raw: "", line: open.line, column: open.column },
				line: open.line,
				column: open.column,
			}
		}

		// Coordinate shape detection.
		// 1. `x, y`       → xy numeric
		// 2. `angle : r`  → polar
		// 3. `name` or `name.anchor` → named-point
		// 4. anything else → raw coord passthrough

		const commaIdx = findOutside(bodyTokens, "COMMA")
		const colonIdx = findOutside(bodyTokens, "COLON")

		if (commaIdx !== -1 && (colonIdx === -1 || commaIdx < colonIdx)) {
			// Numeric xy.
			const left = bodyTokens.slice(0, commaIdx)
			const right = bodyTokens.slice(commaIdx + 1)
			const numbers = this.coordinateNumbers(left, right)
			if (numbers) {
				const [x, y] = numbers
				return {
					kind: "coord",
					relative: false,
					coord: {
						kind: "xy",
						x: x.value,
						y: y.value,
						xUnit: x.unit,
						yUnit: y.unit,
						line: open.line,
						column: open.column,
					},
					line: open.line,
					column: open.column,
				}
			}
			// Fall through to raw.
		}

		if (colonIdx !== -1) {
			const left = bodyTokens.slice(0, colonIdx)
			const right = bodyTokens.slice(colonIdx + 1)
			const numbers = this.coordinateNumbers(left, right)
			if (numbers) {
				const [angle, radius] = numbers
				return {
					kind: "coord",
					relative: false,
					coord: {
						kind: "polar",
						angle: angle.value,
						radius: radius.value,
						radiusUnit: radius.unit,
						line: open.line,
						column: open.column,
					},
					line: open.line,
					column: open.column,
				}
			}
			// fall through to raw.
		}

		// TikZ coordinate intersection: `(A |- B)` or `(A -| B)`.
		// The `|-` / `-|` operators already exist as OPERATOR tokens (they're used by the
		// multi-segment bent-wire rule). When one appears inside a paren expression flanked
		// by two IDENTIFIER-based references, it's the intersection shorthand, not a path
		// operator. Semantics per TikZ manual:
		//   (A |- B) = (A.x, B.y)    - draw a vertical then horizontal line, ending at B.y
		//   (A -| B) = (B.x, A.y)    - draw a horizontal then vertical line, ending at A.y
		{
			const opIdx = bodyTokens.findIndex((t) => t.type === "OPERATOR" && (t.value === "|-" || t.value === "-|"))
			if (opIdx > 0 && opIdx < bodyTokens.length - 1) {
				const leftToks = bodyTokens.slice(0, opIdx)
				const rightToks = bodyTokens.slice(opIdx + 1)
				const left = this.referenceFromTokens(leftToks)
				const right = this.referenceFromTokens(rightToks)
				// Both sides must be parseable as references, each with an optional anchor
				// (`oa.out`, `ic.pin 15`).
				if (left && right) {
					const op = bodyTokens[opIdx].value
					const xSide = op === "|-" ? left : right
					const ySide = op === "|-" ? right : left
					return {
						kind: "coord",
						relative: false,
						coord: {
							kind: "intersection",
							xFrom: xSide.name,
							yFrom: ySide.name,
							xAnchor: xSide.anchor,
							yAnchor: ySide.anchor,
							line: open.line,
							column: open.column,
						},
						line: open.line,
						column: open.column,
					}
				}
			}
		}

		// Named point: `R1`, `R1.north`, `ic.pin 15`, `R1.30`
		const named = this.referenceFromTokens(bodyTokens)
		if (named) {
			return { kind: "named-point", ...named, line: open.line, column: open.column }
		}

		// Raw fallback - include the literal text so the transformer can retry or flag.
		const raw = this.sourceOfTokens(bodyTokens)
		return {
			kind: "coord",
			relative: false,
			coord: { kind: "raw", raw, line: open.line, column: open.column },
			line: open.line,
			column: open.column,
		}
	}

	/**
	 * Parse `controls (c1) and (c2) ..` - assumes the leading `..` has just been consumed and the
	 * cursor sits on the `controls` keyword. Both control coordinates are required; missing or
	 * malformed pieces emit a warning and the segment is dropped (returns null) so the surrounding
	 * path can still recover.
	 */
	private parseControlsSegment(intro: TikzToken): TikzPathControlsSegment | null {
		this.advance() // consume the first `..`

		// `controls` is the only legal continuation of `..` for the syntax we support.
		const ctrlTok = this.peek()
		if (!(ctrlTok.type === "IDENTIFIER" && ctrlTok.value === "controls")) {
			this.collector.warning("Expected 'controls' after '..' in path.", {
				line: intro.line,
				column: intro.column,
				code: "parse-controls-missing",
				suggestion: "The supported syntax is '.. controls (c1) and (c2) ..'.",
			})
			return null
		}
		this.advance()

		const c1Paren = this.check("LPAREN") ? this.parseParenElement() : null
		if (!c1Paren || c1Paren.kind !== "coord") {
			this.collector.warning("Couldn't parse first control point in '.. controls (.) and (.) ..'.", {
				line: intro.line,
				column: intro.column,
				code: "parse-controls-c1",
			})
			return null
		}

		// Optional `and` keyword between the two control points (TikZ requires it; we tolerate it
		// being missing because the parser used to ignore it before the bezier branch landed).
		if (this.peek().type === "IDENTIFIER" && this.peek().value === "and") {
			this.advance()
		}

		const c2Paren = this.check("LPAREN") ? this.parseParenElement() : null
		if (!c2Paren || c2Paren.kind !== "coord") {
			this.collector.warning("Couldn't parse second control point in '.. controls (.) and (.) ..'.", {
				line: intro.line,
				column: intro.column,
				code: "parse-controls-c2",
			})
			return null
		}

		// The closing `..` is required by TikZ before the segment endpoint. If the user wrote a
		// bare connector instead, accept it and warn - they almost certainly meant `..`.
		if (this.peek().type === "DOTDOT") {
			this.advance()
		} else {
			this.collector.warning("Missing closing '..' after the controls block - assuming it.", {
				line: intro.line,
				column: intro.column,
				code: "parse-controls-trailing",
			})
		}

		return {
			kind: "controls",
			c1: c1Paren.coord,
			c2: c2Paren.coord,
			line: intro.line,
			column: intro.column,
		}
	}

	/**
	 * Read `name` or `name.anchor`, on its own or as one side of an intersection. The anchor may be several
	 * IDENTIFIER / NUMBER tokens (`pin 15`); its original spacing is kept. It can also be an angle (`R1.30`, `R1.-90`).
	 */
	private referenceFromTokens(toks: TikzToken[]): { name: string; anchor?: string } | null {
		if (toks.length === 0 || toks[0].type !== "IDENTIFIER") return null
		if (toks.length === 1) return { name: toks[0].value }
		const text = (from: number) => this.collector.sourceText.slice(from, toks[toks.length - 1].end).trim()
		// the lexer reads `.30` as a number
		if (toks.length === 2 && toks[1].type === "NUMBER" && text(toks[1].offset).startsWith(".")) {
			return { name: toks[0].value, anchor: text(toks[1].offset + 1) }
		}
		if (toks.length < 3 || toks[1].type !== "DOT") return null
		for (let k = 2; k < toks.length; k++) {
			if (toks[k].type !== "IDENTIFIER" && toks[k].type !== "NUMBER") return null
		}
		return { name: toks[0].value, anchor: text(toks[2].offset) }
	}

	/** The options, the name and the position of a node, which can be in any order: `[draw] (a) at (1,1)`, `at (1,1) [draw] (a)` */
	private parseNodeParts(): { options?: TikzOptionList; name?: string; at?: TikzCoordinate } {
		let options: TikzOptionList | undefined
		let name: string | undefined
		let at: TikzCoordinate | undefined
		for (;;) {
			if (this.check("LBRACKET")) {
				const more = this.parseOptionList()
				options =
					options ?
						{
							...options,
							entries: [...options.entries, ...more.entries],
							raw: `${options.raw}, ${more.raw}`,
						}
					:	more
			} else if (this.check("LPAREN") && name === undefined) {
				const paren = this.parseParenElement()
				if (paren?.kind === "named-point") name = paren.name
				else if (paren?.kind === "coord" && paren.coord.kind === "raw") name = paren.coord.raw
				// a second one is the next point of the path: `coordinate (a) (1,0)`
				name ??= ""
			} else if (!at && this.check("IDENTIFIER") && this.peek().value === "at") {
				this.advance()
				if (!this.check("LPAREN")) continue
				const paren = this.parseParenElement()
				if (paren?.kind === "coord") at = paren.coord
				else if (paren?.kind === "named-point") {
					const { name, anchor, shift, line, column } = paren
					at = { kind: "named", name, anchor, shift, line, column }
				}
			} else {
				return { options, name: name || undefined, at }
			}
		}
	}

	private parseEmbeddedNode(): TikzPathEmbeddedNode {
		const cmdTok = this.advance()
		const { options, name, at } = this.parseNodeParts()
		const isCoordinate =
			(cmdTok.parsed?.name ?? cmdTok.value.replace(/^\\/, "")) === "coordinate" || hasCoordinateShape(options)
		const command = isCoordinate ? "coordinate" : "node"

		let label: string | undefined
		if (this.check("LBRACE")) label = this.parseBracedText()

		return {
			kind: "embedded-node",
			command,
			line: cmdTok.line,
			column: cmdTok.column,
			options,
			name,
			at,
			label,
		}
	}

	// ------------- \node / \coordinate ------------------------------------------------------ //

	private parseNode(): NodeStatement {
		const cmdTok = this.advance()
		const cmdName = cmdTok.parsed?.name ?? cmdTok.value.replace(/^\\/, "")

		const { options, name, at } = this.parseNodeParts()

		// Label body (for \node), absent for \coordinate.
		let label: string | undefined
		let labelOmitted = true
		if (this.check("LBRACE")) {
			label = this.parseBracedText()
			labelOmitted = false
		}

		// `\node ... {} node[...] at (...) {...};` - more nodes chained onto the same statement.
		const chained: TikzPathEmbeddedNode[] = []
		while (this.check("IDENTIFIER") && (this.peek().value === "node" || this.peek().value === "coordinate")) {
			chained.push(this.parseEmbeddedNode())
		}

		// Terminating ';' - enforced but missing is only a warning.
		if (!this.match("SEMICOLON")) {
			this.collector.warning("A \\node / \\coordinate statement wasn't ended with ';'.", {
				line: cmdTok.line,
				column: cmdTok.column,
				code: "parse-missing-semicolon",
				suggestion: "Every \\node / \\coordinate line should end with a ';'.",
			})
		}

		return {
			kind: "node",
			command: hasCoordinateShape(options) ? "coordinate" : cmdName,
			line: cmdTok.line,
			column: cmdTok.column,
			options,
			name,
			at,
			label,
			labelOmitted,
			chained,
		}
	}

	// ------------- Option lists ------------------------------------------------------------- //

	private parseOptionList(): TikzOptionList {
		const openTok = this.advance() // LBRACKET
		const bodyStart = this.pos
		let depth = 1
		while (!this.isAtEnd() && depth > 0) {
			const t = this.peek()
			if (t.type === "LBRACKET") depth++
			else if (t.type === "RBRACKET") depth--
			if (depth === 0) break
			this.advance()
		}
		const bodyTokens = this.tokens.slice(bodyStart, this.pos)
		this.match("RBRACKET")
		return {
			entries: splitOptionEntries(bodyTokens, this.collector.sourceText),
			raw: this.sourceOfTokens(bodyTokens),
			line: openTok.line,
			column: openTok.column,
		}
	}

	private parseBraceOptionList(): TikzOptionList {
		const openTok = this.advance() // LBRACE
		const bodyStart = this.pos
		let depth = 1
		while (!this.isAtEnd() && depth > 0) {
			const t = this.peek()
			if (t.type === "LBRACE") depth++
			else if (t.type === "RBRACE") depth--
			if (depth === 0) break
			this.advance()
		}
		const bodyTokens = this.tokens.slice(bodyStart, this.pos)
		this.match("RBRACE")
		return {
			entries: splitOptionEntries(bodyTokens, this.collector.sourceText),
			raw: this.sourceOfTokens(bodyTokens),
			line: openTok.line,
			column: openTok.column,
		}
	}

	/**
	 * Read balanced `{...}` text literally. Keeps inner braces intact so math-mode labels and
	 * nested groups survive.
	 */
	private parseBracedText(): string {
		this.advance() // LBRACE - position is all we need; start offset taken from next token.
		const bodyStart = this.pos
		let depth = 1
		while (!this.isAtEnd() && depth > 0) {
			const t = this.peek()
			if (t.type === "LBRACE") depth++
			else if (t.type === "RBRACE") depth--
			if (depth === 0) break
			this.advance()
		}
		const bodyTokens = this.tokens.slice(bodyStart, this.pos)
		this.match("RBRACE")
		// Reconstruct from original source rather than token values so we preserve spaces and
		// math-mode escapes verbatim.
		if (bodyTokens.length === 0) return ""
		const firstTok = bodyTokens[0]
		const lastTok = bodyTokens[bodyTokens.length - 1]
		return this.collector.sourceText.slice(firstTok.offset, lastTok.end)
	}

	// ------------- Helpers: token navigation ------------------------------------------------ //

	private peek(offset: number = 0): TikzToken {
		return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)]
	}

	private advance(): TikzToken {
		const t = this.tokens[this.pos]
		if (!this.isAtEnd()) this.pos++
		return t
	}

	private previousEnd(): number {
		const t = this.tokens[Math.max(0, this.pos - 1)]
		return t?.end ?? 0
	}

	private check(type: TikzTokenType): boolean {
		return this.peek().type === type
	}

	private match(type: TikzTokenType): boolean {
		if (this.check(type)) {
			this.advance()
			return true
		}
		return false
	}

	private isAtEnd(): boolean {
		return this.peek().type === "EOF"
	}

	/** Assert-and-consume for tokens we already know are there. */
	private consume(type: TikzTokenType, _label: string): TikzToken {
		if (!this.check(type)) {
			throw new Error(`internal: expected ${type} ('${_label}'), got ${this.peek().type}`)
		}
		return this.advance()
	}

	/** Does the current token look like the start of a top-level statement? */
	private looksLikeStatementStart(): boolean {
		const t = this.peek()
		if (t.type !== "COMMAND") return false
		const n = t.parsed?.name ?? ""
		return (
			n === "draw" ||
			n === "draw*" ||
			n === "node" ||
			n === "coordinate" ||
			n === "path" ||
			n === "path*" ||
			n === "fill" ||
			n === "filldraw" ||
			n === "ctikzset" ||
			n === "usetikzlibrary" ||
			n === "begin" ||
			n === "end"
		)
	}

	// ------------- Error-recovery utilities ------------------------------------------------ //

	private synchronize(): void {
		// Advance until we find a ';' or a token that looks like a new statement start.
		while (!this.isAtEnd()) {
			if (this.check("SEMICOLON")) {
				this.advance()
				return
			}
			if (this.looksLikeStatementStart()) return
			this.advance()
		}
	}

	/**
	 * Capture the source spanning from `startTok` up to (but not including) the next
	 * sync point. Used when we're building an UnknownStatement from a failure.
	 */
	private captureSliceUntilSync(startTok: TikzToken): string {
		// We don't consume here - just peek forward so callers that call synchronize() afterwards
		// still make the proper advance.
		let j = this.pos
		while (j < this.tokens.length && this.tokens[j].type !== "EOF") {
			if (this.tokens[j].type === "SEMICOLON") break
			const t = this.tokens[j]
			if (t.type === "COMMAND") {
				const n = t.parsed?.name ?? ""
				if (
					n === "draw" ||
					n === "node" ||
					n === "coordinate" ||
					n === "ctikzset" ||
					n === "begin" ||
					n === "end"
				)
					break
			}
			j++
		}
		const last = this.tokens[Math.max(this.pos, j - 1)]
		return this.collector.sourceText
			.slice(startTok.offset, last?.end ?? startTok.end)
			.trim()
			.slice(0, 240)
	}

	private unknownFromHere(startTok: TikzToken, reason: string): UnknownStatement {
		this.collector.warning(reason, {
			line: startTok.line,
			column: startTok.column,
			code: "parse-unknown",
			suggestion: "The rest of your circuit will still be imported.",
		})
		const source = this.captureSliceUntilSync(startTok)
		this.synchronize()
		return { kind: "unknown", line: startTok.line, column: startTok.column, source, reason }
	}

	private sourceBetween(startOffset: number, endOffset: number): string {
		return this.collector.sourceText.slice(startOffset, endOffset)
	}

	private sourceOfTokens(toks: TikzToken[]): string {
		if (toks.length === 0) return ""
		return this.collector.sourceText.slice(toks[0].offset, toks[toks.length - 1].end)
	}
}

// ===================================================================================== //
// Standalone helpers
// ===================================================================================== //

/** `node[coordinate] (a) {}` is the same as `coordinate (a)` */
const hasCoordinateShape = (options: TikzOptionList | undefined): boolean =>
	!!options?.entries.some(
		({ key, value }) => (key === "coordinate" && !value) || (key === "shape" && value === "coordinate")
	)

/** The index of the first token of a type that isn't in braces or parentheses, or -1 */
function findOutside(tokens: TikzToken[], type: TikzTokenType): number {
	let depth = 0
	return tokens.findIndex((token) => {
		if (token.type === "LBRACE" || token.type === "LPAREN") depth++
		else if (token.type === "RBRACE" || token.type === "RPAREN") depth--
		return depth === 0 && token.type === type
	})
}

/**
 * Reduce a token sequence like `-2.5 cm` into a single numeric value. Returns undefined when the
 * sequence doesn't look like a number (e.g. an identifier slipped in). Whitespace tokens are
 * impossible - the lexer dropped them - so the only shapes we need to handle are:
 *   NUMBER                    → {value, unit}
 *   NUMBER IDENTIFIER(unit)   → {value, unit}
 *   IDENTIFIER(unit-less name) → undefined
 * `length` is how many tokens it used.
 */
function numberFromTokens(tokens: TikzToken[]): { value: number; unit?: string; length: number } | undefined {
	if (tokens.length === 0) return undefined
	const first = tokens[0]
	if (first.type !== "NUMBER") return undefined
	const value = first.parsed?.numeric
	if (value === undefined || Number.isNaN(value)) return undefined
	let unit = first.parsed?.unit
	let length = 1
	if (unit === undefined && tokens.length >= 2 && tokens[1].type === "IDENTIFIER") {
		const candidate = tokens[1].value
		if (/^(cm|mm|pt|in|em|ex)$/.test(candidate)) {
			unit = candidate
			length = 2
		}
	}
	return { value, unit, length }
}

/**
 * Split a flat option-body token list into individual key/value entries on top-level commas.
 * Tracks brace/bracket depth so commas inside nested constructs (like `align={north east}` or
 * `pin={[pin edge={latex-}]above:V_CC}`) don't split incorrectly.
 *
 * `source` is the full original text so keys and values can be extracted as contiguous slices -
 * that way a value like `1k` or `resistors/scale` keeps its original shape instead of being
 * reconstructed from space-joined token values.
 */
/** LaTeX document commands around a picture, skipped with a note. */
const PREAMBLE_COMMANDS = new Set([
	"documentclass",
	"pagestyle",
	"thispagestyle",
	"title",
	"author",
	"date",
	"maketitle",
	"centering",
	"caption",
	"label",
])

/** Environments that only wrap a picture; their body is read as usual. */
const DOCUMENT_ENVIRONMENTS = new Set(["document", "figure", "center", "minipage", "frame"])

function splitOptionEntries(tokens: TikzToken[], source: string): TikzOption[] {
	const entries: TikzOption[] = []
	let depth = 0
	let start = 0
	const push = (endIdx: number) => {
		const slice = tokens.slice(start, endIdx)
		if (slice.length === 0) return
		// Find top-level '=' split for key/value.
		let eqIdx = -1
		let d = 0
		for (let i = 0; i < slice.length; i++) {
			const t = slice[i]
			if (t.type === "LBRACE" || t.type === "LBRACKET") d++
			else if (t.type === "RBRACE" || t.type === "RBRACKET") d--
			else if (d === 0 && t.type === "EQUALS") {
				eqIdx = i
				break
			}
		}
		const first = slice[0]
		if (eqIdx === -1) {
			const key = sliceSourceOfTokens(slice, source)
			if (key.length === 0) return
			entries.push({ key, value: undefined, line: first.line, column: first.column })
		} else {
			const keySlice = slice.slice(0, eqIdx)
			const valSlice = slice.slice(eqIdx + 1)
			const key = sliceSourceOfTokens(keySlice, source)
			const value = sliceSourceOfTokens(valSlice, source)
			if (key.length === 0) return
			entries.push({ key, value, line: first.line, column: first.column })
		}
	}
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i]
		if (t.type === "LBRACE" || t.type === "LBRACKET") depth++
		else if (t.type === "RBRACE" || t.type === "RBRACKET") depth--
		else if (depth === 0 && t.type === "COMMA") {
			push(i)
			start = i + 1
		}
	}
	push(tokens.length)
	return entries
}

/**
 * Extract the original source text spanned by a token range, trimmed. This preserves whatever
 * was between the tokens verbatim - critical for values like `1k`, `R1.north`, `{rgb,255:...}`
 * which would be scrambled by joining token .value strings with spaces.
 */
function sliceSourceOfTokens(tokens: TikzToken[], source: string): string {
	if (tokens.length === 0) return ""
	const first = tokens[0]
	const last = tokens[tokens.length - 1]
	return source.slice(first.offset, last.end).trim()
}
