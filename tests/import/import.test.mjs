#!/usr/bin/env node
/**
 * Minimal fixture harness for the TikZ import pipeline.
 *
 * Runs on Node's native TypeScript support, with `npm test` (Node 24 or newer). We deliberately
 * bypass the `internal.ts` barrel because it re-exports DOM-only modules (SVG.js controllers)
 * that break under Node. Instead we import tikzLexer.ts / tikzParser.ts / diagnostics.ts
 * directly and provide hand-written fixtures.
 *
 * The harness returns a non-zero exit code on any assertion failure, which is
 * what Node's test runner checks. No external test framework required.
 */

// --- Local import paths (bypass barrel) ------------------------------------------------ //
// The internal.ts barrel pulls in SVG.js and controllers which aren't safe to import under
// Node. `tikzLexer` has no runtime deps; `tikzParser` only imports from `internal` - but only
// the *type* of DiagnosticsCollector + tikzLexer output. We stub-import from a narrow shim.

import { fileURLToPath, pathToFileURL } from "node:url"
import path from "node:path"

const here = path.dirname(fileURLToPath(import.meta.url))
// A file URL, not an OS path: on Windows, import() rejects a drive path such as C: as an unknown URL scheme.
const rootSrc = pathToFileURL(path.resolve(here, "../../src/scripts")).href

// Node strips TS at import time when the extension is .ts; our files are .ts so this works.
const { tokenizeTikz } = await import(`${rootSrc}/import/tikzLexer.ts`)
const diagnosticsMod = await import(`${rootSrc}/import/diagnostics.ts`)
const parserMod = await import(`${rootSrc}/import/tikzParser.ts`)
const { DiagnosticsCollector } = diagnosticsMod
const { parseTikz } = parserMod

// --- Tiny assertion helpers -------------------------------------------------------------- //

let failures = 0
let passes = 0

function assert(cond, label, detail) {
	if (cond) {
		passes++
		return
	}
	failures++
	console.error(`  ✗ ${label}`)
	if (detail !== undefined) console.error("    " + detail)
}

function eqDeep(a, b) {
	return JSON.stringify(a) === JSON.stringify(b)
}

function summary(title) {
	console.log(`\n=== ${title} ===`)
}

// --- Fixture: basic lexer behaviour ------------------------------------------------------- //

summary("Lexer: path operators and numbers")
{
	const collector = new DiagnosticsCollector("\\draw (0,0) -- (1.5cm, -2.5e-1) to[R=1k] (3,4);")
	const toks = tokenizeTikz(collector.sourceText, collector)
	const types = toks.map((t) => t.type)
	assert(types[0] === "COMMAND", "Starts with COMMAND", `got ${types[0]}`)
	assert(types.includes("OPERATOR"), "Contains OPERATOR token")
	const semiIdx = types.indexOf("SEMICOLON")
	assert(semiIdx > 0, "Has terminating SEMICOLON")
	assert(types[types.length - 1] === "EOF", "Ends with EOF")

	// Verify the 1.5cm number carries its unit.
	const cmTok = toks.find((t) => t.type === "NUMBER" && t.parsed?.unit === "cm")
	assert(!!cmTok, "Picks up cm-suffixed number")
	assert(cmTok.parsed.numeric === 1.5, "Parses 1.5 as numeric", `got ${cmTok?.parsed?.numeric}`)

	// Negative exponent.
	const negExp = toks.find((t) => t.type === "NUMBER" && Math.abs(t.parsed?.numeric + 0.25) < 1e-9)
	assert(!!negExp, "Parses -2.5e-1 as -0.25")
}

summary("Lexer: ILLEGAL character produces diagnostic, not a throw")
{
	const collector = new DiagnosticsCollector("\\draw \u0000 (0,0);")
	const toks = tokenizeTikz(collector.sourceText, collector)
	const illegal = toks.find((t) => t.type === "ILLEGAL")
	assert(!!illegal, "Emits an ILLEGAL token for NUL")
	assert(collector.count("warning") >= 1, "Emits a warning diagnostic")
}

// --- Fixture: parser AST shapes ---------------------------------------------------------- //

summary("Parser: simple wire")
{
	const src = "\\draw (0,0) -- (2,3);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	assert(doc.statements.length === 1, "One statement")
	const stmt = doc.statements[0]
	assert(stmt.kind === "draw", "Statement is a draw")
	assert(stmt.elements.length === 3, "Three path elements (coord, connector, coord)", `got ${stmt.elements.length}`)
	assert(stmt.elements[0].kind === "coord", "First element is a coord")
	assert(stmt.elements[1].kind === "connector", "Middle element is a connector")
	assert(stmt.elements[1].operator === "--", "Connector is '--'")
	assert(stmt.elements[2].kind === "coord", "Third element is a coord")
	assert(collector.count("error") === 0, "No errors", JSON.stringify(collector.all()))
}

summary("Parser: to[R=1k] path-symbol")
{
	const src = "\\draw (0,0) to[R=1k] (2,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const stmt = doc.statements[0]
	const toEl = stmt.elements.find((e) => e.kind === "to")
	assert(!!toEl, "Has a 'to' path element")
	assert(!!toEl.options && toEl.options.entries.length > 0, "to[...] has options")
	const rOpt = toEl.options?.entries.find((o) => o.key === "R")
	assert(!!rOpt, "R option was extracted")
	assert(rOpt.value === "1k", `R's value is "1k"`, `got "${rOpt?.value}"`)
}

summary("Parser: tikzpicture environment + options")
{
	const src = "\\begin{tikzpicture}[thick]\n  \\draw (0,0) -- (1,0);\n\\end{tikzpicture}"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	assert(!!doc.environmentOptions, "Captured environment options")
	assert(
		doc.environmentOptions?.entries.some((o) => o.key === "thick"),
		"'thick' key present in environment options"
	)
	assert(
		doc.statements.some((s) => s.kind === "draw"),
		"Draw inside the env is still a top-level statement"
	)
}

summary("Parser: \\ctikzset aggregation")
{
	const src = "\\ctikzset{resistors/scale=1.2}\n\\ctikzset{americanresistors}\n\\draw (0,0) -- (1,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	assert(
		doc.ctikzsetOptions.entries.length >= 2,
		"Aggregates both \\ctikzset declarations",
		`got ${doc.ctikzsetOptions.entries.length}`
	)
	assert(
		doc.ctikzsetOptions.entries.some((o) => o.key.includes("resistors/scale")),
		"First setting key preserved"
	)
}

summary("Parser: recovery from a broken line")
{
	const src = "\\garbage;\n\\draw (0,0) -- (1,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	// An unknown command at the top level should not prevent the following \draw from parsing.
	const draw = doc.statements.find((s) => s.kind === "draw")
	assert(!!draw, "\\draw still parsed despite a preceding unknown statement")
	assert(collector.count("warning") >= 1, "Emitted at least one warning for the unknown command")
}

summary("Parser: labelled node")
{
	const src = "\\node [nmos] (M1) at (2,3) {$M_1$};"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const node = doc.statements.find((s) => s.kind === "node")
	assert(!!node, "Node parsed")
	assert(node.name === "M1", `Name is M1`, `got ${node?.name}`)
	assert(node.label === "$M_1$", `Label preserved verbatim`, `got ${node?.label}`)
	assert(
		node.at?.kind === "xy" && node.at.x === 2 && node.at.y === 3,
		`Position is (2,3)`,
		`got ${JSON.stringify(node?.at)}`
	)
}

summary("Parser: polar coordinate")
{
	const src = "\\draw (0,0) -- (45:2cm);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const coord = doc.statements[0].elements.find((e) => e.kind === "coord" && e.coord.kind === "polar")
	assert(!!coord, "Polar coordinate recognised")
	assert(coord.coord.angle === 45, "Angle 45°")
	assert(coord.coord.radius === 2 && coord.coord.radiusUnit === "cm", "Radius 2cm")
}

summary("Parser: missing semicolon -> warning, still recovers")
{
	const src = "\\draw (0,0) -- (1,0)\n\\draw (0,0) -- (0,1);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const draws = doc.statements.filter((s) => s.kind === "draw")
	assert(draws.length === 2, "Both \\draw statements survived", `got ${draws.length}`)
	assert(
		collector.all().some((d) => d.code === "parse-missing-semicolon"),
		"Emitted 'parse-missing-semicolon' diagnostic"
	)
}

summary("Parser: named point with anchor")
{
	const src = "\\coordinate (A) at (0,0);\n\\draw (A.north) -- (1,1);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const draw = doc.statements.find((s) => s.kind === "draw")
	const named = draw.elements.find((e) => e.kind === "named-point")
	assert(!!named, "Parses (A.north) as a named-point element")
	assert(named.name === "A" && named.anchor === "north", "Name and anchor extracted")
}

summary("Parser: embedded node inside a path")
{
	const src = "\\draw (0,0) -- (2,0) node[above] (lbl) {$V_{cc}$};"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const draw = doc.statements[0]
	const embedded = draw.elements.find((e) => e.kind === "embedded-node")
	assert(!!embedded, "Embedded node element present")
	assert(embedded.name === "lbl", "Name captured")
	assert(embedded.label === "$V_{cc}$", `Label preserved`, `got ${embedded?.label}`)
}

summary("Parser: multi-segment bent wire")
{
	const src = "\\draw (0,0) -- (2,0) -| (4,2) |- (6,2);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const draw = doc.statements[0]
	const ops = draw.elements.filter((e) => e.kind === "connector").map((c) => c.operator)
	assert(eqDeep(ops, ["--", "-|", "|-"]), "Connectors in correct order", `got ${JSON.stringify(ops)}`)
}

summary("Parser: op-amp anchor sign-names (oa.-) / (oa.+)")
{
	// Op-amp pins in CircuiTikZ are named `-` (inverting) and `+` (non-inverting). The lexer
	// must tokenize the bare signs as IDENTIFIERs so the paren rule can match `IDENT . IDENT`.
	const src = "\\draw (oa.-) -- (1,1); \\draw (oa.+) -- (1,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	// No lex-illegal warnings for the signs.
	const illegals = collector.all().filter((d) => d.code === "lex-illegal")
	assert(
		illegals.length === 0,
		"No ILLEGAL warnings for '-' / '+' as anchor names",
		`got ${illegals.length}: ${illegals.map((d) => d.message).join("; ")}`
	)
	const named = doc.statements.flatMap((s) => s.elements ?? []).filter((e) => e.kind === "named-point")
	assert(named.length === 2, "Both (oa.-) and (oa.+) parse as named-points", `got ${named.length}`)
	assert(named[0].name === "oa" && named[0].anchor === "-", "oa.- captured", `got ${JSON.stringify(named[0])}`)
	assert(named[1].name === "oa" && named[1].anchor === "+", "oa.+ captured", `got ${JSON.stringify(named[1])}`)
}

summary("Lexer: math-mode label with leading sign stays silent")
{
	// `{$+V_{CC}$}` used to emit an ILLEGAL warning for the inner '+'. The label body is
	// reconstructed from source slice, so the rendered label is already correct - the only
	// visible regression would be the extra warning, which this test guards against.
	const src = "\\node at (0,0) {$+V_{CC}$};"
	const collector = new DiagnosticsCollector(src)
	parseTikz(src, collector)
	const illegals = collector.all().filter((d) => d.code === "lex-illegal")
	assert(illegals.length === 0, "No ILLEGAL warnings for signs inside math labels", `got ${illegals.length}`)
}

summary("Lexer: annotation-position modifiers i^= / v^= tokenize cleanly")
{
	// CircuiTikZ uses `i^=...` and `v^=...` to place a current or voltage label above the
	// component (the `_` counterpart places it below). Before the fix the `^` caret tripped
	// the ILLEGAL-char fallback even though the rendered label was still correct. This test
	// guards against the regression for both `i^` and `v^` modifiers.
	const src = "\\draw (0,0) to[R, l=$R_C$, i^=$I_C$, v^=$V_R$] (2,0);"
	const collector = new DiagnosticsCollector(src)
	parseTikz(src, collector)
	const illegals = collector.all().filter((d) => d.code === "lex-illegal")
	assert(
		illegals.length === 0,
		"No ILLEGAL warnings for caret inside option keys",
		`got ${illegals.length}: ${illegals.map((d) => d.message).join("; ")}`
	)
}

summary("Parser: \\node at (name.anchor) accepts named-points")
{
	// `at (ant.north)` used to be silently dropped by the `at`-clause handler because
	// only numeric / polar coords were accepted. The resulting stmt.at was undefined,
	// so the node was skipped with a "didn't have an 'at (x,y)' position" warning.
	const src = "\\coordinate (ant) at (5,5); \\node[above] at (ant.north) {2.4 GHz};"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const nodeStmt = doc.statements.find((s) => s.command === "node")
	assert(nodeStmt?.at?.kind === "named", "at-clause parsed as a named coord", `got ${nodeStmt?.at?.kind}`)
	assert(
		nodeStmt.at.name === "ant" && nodeStmt.at.anchor === "north",
		"name / anchor preserved",
		`got ${JSON.stringify(nodeStmt.at)}`
	)
	const skipWarnings = collector.all().filter((d) => d.code === "transform-node-no-pos")
	assert(skipWarnings.length === 0, "No 'no at (x,y) position' warnings", `got ${skipWarnings.length}`)
}

summary("Parser: coordinate-intersection shorthand (A |- B) / (A -| B)")
{
	// TikZ's perp-of-two-points. Semantics:
	//   (A |- B) = (A.x, B.y) - "go down from A, then across to B"
	//   (A -| B) = (B.x, A.y) - "go across from A, then up to B"
	const src = "\\coordinate (A) at (1,5); \\coordinate (B) at (4,2); \\draw (A) -- (A |- B) -- (A -| B);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const drawStmt = doc.statements.find((s) => s.kind === "draw")
	const coords = drawStmt.elements.filter((e) => e.kind === "coord").map((c) => c.coord)
	const intersections = coords.filter((c) => c.kind === "intersection")
	assert(intersections.length === 2, "Both intersections parsed", `got ${intersections.length}`)
	assert(
		intersections[0].xFrom === "A" && intersections[0].yFrom === "B",
		"|- takes x from left, y from right",
		`got ${JSON.stringify(intersections[0])}`
	)
	assert(
		intersections[1].xFrom === "B" && intersections[1].yFrom === "A",
		"-| takes x from right, y from left",
		`got ${JSON.stringify(intersections[1])}`
	)
	const rawWarnings = collector.all().filter((d) => d.code === "transform-coord-raw")
	assert(rawWarnings.length === 0, "No raw-coord fallback warnings", `got ${rawWarnings.length}`)
}

summary("Parser: compound anchor names like (ic.pin 15)")
{
	// CircuiTikZ's DIP-chip / multi-pin components expose anchor names that contain a space,
	// such as `(ic.pin 15)`, `(ic.pin 1)`, `(ic.pin edge)`. The named-point rule needs to
	// absorb the trailing IDENTIFIER/NUMBER tokens into the anchor and preserve the spacing.
	const src = "\\draw (ic.pin 15) -- (ic.pin 1) -- (chip.pin edge);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const named = doc.statements.flatMap((s) => s.elements ?? []).filter((e) => e.kind === "named-point")
	assert(named.length === 3, "All three compound-anchor parens parse as named-points", `got ${named.length}`)
	assert(
		named[0].name === "ic" && named[0].anchor === "pin 15",
		"pin 15 preserved",
		`got ${JSON.stringify(named[0])}`
	)
	assert(named[1].name === "ic" && named[1].anchor === "pin 1", "pin 1 preserved", `got ${JSON.stringify(named[1])}`)
	assert(
		named[2].name === "chip" && named[2].anchor === "pin edge",
		"pin edge preserved",
		`got ${JSON.stringify(named[2])}`
	)
	// No "Couldn't parse coordinate" warnings should be emitted by the parser.
	const rawWarnings = collector.all().filter((d) => d.code === "transform-coord-raw")
	assert(rawWarnings.length === 0, "No raw-coordinate fallback warnings", `got ${rawWarnings.length}`)
}

// --- Lexer: `..` becomes a DOTDOT token ---------------------------------------------------- //
//
// A bare `.` still tokenises as DOT; two of them in a row collapse to a single DOTDOT so the
// parser can recognise the `..controls..` connector cleanly.

summary("Lexer: '..' tokenizes as DOTDOT")
{
	const collector = new DiagnosticsCollector("\\draw (0,0) .. controls (1,2) and (2,2) .. (3,0);")
	const toks = tokenizeTikz(collector.sourceText, collector)
	const types = toks.map((t) => t.type)
	const dotdotCount = types.filter((t) => t === "DOTDOT").length
	assert(dotdotCount === 2, "Two `..` tokens picked up", `got ${dotdotCount}`)
	const stayDot = toks.find((t) => t.type === "DOT")
	assert(!stayDot, "No bare DOT tokens leak through", `got ${JSON.stringify(stayDot)}`)
}

summary("Lexer: a single '.' inside (1.5, 2) stays inside the NUMBER")
{
	const collector = new DiagnosticsCollector("(1.5, 2.0)")
	const toks = tokenizeTikz(collector.sourceText, collector)
	const numbers = toks.filter((t) => t.type === "NUMBER")
	assert(numbers.length === 2, "Two numbers", `got ${numbers.length}`)
	assert(numbers[0].parsed?.numeric === 1.5, "1.5 parses", `got ${numbers[0].parsed?.numeric}`)
	const dots = toks.filter((t) => t.type === "DOT" || t.type === "DOTDOT")
	assert(dots.length === 0, "No stray dot tokens emerge from numeric context")
}

// --- Parser: `..controls..` produces a controls path element ------------------------------- //

summary("Parser: '.. controls (c1) and (c2) .. (P1)' parses as a controls segment")
{
	const src = "\\draw (0,0) .. controls (1,2) and (2,2) .. (3,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const drawStmt = doc.statements.find((s) => s.kind === "draw")
	assert(!!drawStmt, "Draw statement parsed")
	const controls = drawStmt.elements.filter((e) => e.kind === "controls")
	assert(controls.length === 1, "One controls segment", `got ${controls.length}`)
	assert(
		controls[0].c1.kind === "xy" && controls[0].c1.x === 1 && controls[0].c1.y === 2,
		"c1 parses as (1,2)",
		`got ${JSON.stringify(controls[0].c1)}`
	)
	assert(
		controls[0].c2.kind === "xy" && controls[0].c2.x === 2 && controls[0].c2.y === 2,
		"c2 parses as (2,2)",
		`got ${JSON.stringify(controls[0].c2)}`
	)
	const coords = drawStmt.elements.filter((e) => e.kind === "coord")
	assert(coords.length === 2, "Two coordinates flank the segment", `got ${coords.length}`)
}

summary("Parser: chained '.. controls (.) and (.) .. (.) .. controls (.) and (.) .. (.)'")
{
	const src = "\\draw (0,0) .. controls (1,2) and (1.5,1) .. (2,0) .. controls (2.5,1) and (3,2) .. (4,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const drawStmt = doc.statements.find((s) => s.kind === "draw")
	const controls = drawStmt.elements.filter((e) => e.kind === "controls")
	assert(controls.length === 2, "Two segments parsed", `got ${controls.length}`)
	const coords = drawStmt.elements.filter((e) => e.kind === "coord")
	assert(coords.length === 3, "Three coordinates", `got ${coords.length}`)
	const warnings = collector.all().filter((d) => d.severity === "warning")
	assert(warnings.length === 0, "No warnings on a clean fragment", `got ${JSON.stringify(warnings)}`)
}

summary("Parser: missing 'controls' after '..' → warning, not crash")
{
	const src = "\\draw (0,0) .. (3,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	assert(doc.statements.length >= 1, "Draw statement survives the bad fragment")
	const codes = collector.all().map((d) => d.code)
	assert(codes.includes("parse-controls-missing"), "Emits parse-controls-missing", `codes=${codes.join(",")}`)
}

summary("Parser: missing trailing '..' → warning, segment still produced")
{
	const src = "\\draw (0,0) .. controls (1,2) and (2,2) (3,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const drawStmt = doc.statements.find((s) => s.kind === "draw")
	const controls = drawStmt.elements.filter((e) => e.kind === "controls")
	assert(controls.length === 1, "Segment is still emitted", `got ${controls.length}`)
	const codes = collector.all().map((d) => d.code)
	assert(codes.includes("parse-controls-trailing"), "Emits parse-controls-trailing")
}

// --- Stress test: long alternating spline + wire path -------------------------------------- //

summary("Parser: stress - 20-segment alternating spline+wire mix doesn't choke")
{
	let src = "\\draw (0,0)"
	for (let i = 1; i <= 20; i++) {
		if (i % 2 === 0) {
			src += ` .. controls (${i - 0.5},${i + 1}) and (${i - 0.3},${i - 1}) .. (${i},0)`
		} else {
			src += ` -- (${i},0)`
		}
	}
	src += ";"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const drawStmt = doc.statements.find((s) => s.kind === "draw")
	const controls = drawStmt.elements.filter((e) => e.kind === "controls")
	assert(controls.length === 10, "All 10 controls segments parsed", `got ${controls.length}`)
	const conns = drawStmt.elements.filter((e) => e.kind === "connector")
	assert(conns.length === 10, "All 10 wire connectors parsed", `got ${conns.length}`)
	const errors = collector.all().filter((d) => d.severity === "error")
	assert(errors.length === 0, "No errors", `got ${JSON.stringify(errors)}`)
}

// --- Key paths, inline coordinates, intersection anchors ----------------------------------- //

summary("Lexer: TikZ key paths with '/' tokenize cleanly")
{
	// `\ctikzset{resistors/scale=0.8}` and `voltage/distance from node=...` used to emit an
	// "Unrecognised character '/'" warning even though the key itself was read correctly.
	const src = "\\ctikzset{resistors/scale=0.8}\n\\draw (0,0) to[R, voltage/distance from node=.5] (2,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const illegals = collector.all().filter((d) => d.code === "lex-illegal")
	assert(
		illegals.length === 0,
		"No ILLEGAL warnings for '/' in key paths",
		`got ${illegals.length}: ${illegals.map((d) => d.message).join("; ")}`
	)
	const cs = doc.statements.find((s) => s.kind === "ctikzset")
	assert(
		cs?.options?.entries?.[0]?.key === "resistors/scale",
		"ctikzset key kept whole",
		`got ${JSON.stringify(cs?.options?.entries?.[0])}`
	)
	const toks = tokenizeTikz("a/b", new DiagnosticsCollector("a/b"))
	assert(toks[0].type === "IDENTIFIER" && toks[0].value === "a/b", "a/b is one IDENTIFIER", `got ${toks[0].value}`)
	const dashes = tokenizeTikz("(0,0) -- (1,0)", new DiagnosticsCollector("(0,0) -- (1,0)"))
	assert(
		dashes.some((t) => t.type === "OPERATOR" && t.value === "--"),
		"'--' is still an operator"
	)
}

summary("Parser: inline `coordinate (a)` is marked as a coordinate, not a node")
{
	const src = "\\draw (0,0) to[R] (2,0) coordinate (a) node[right] (lbl) {x};"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const embedded = doc.statements[0].elements.filter((e) => e.kind === "embedded-node")
	assert(embedded.length === 2, "Both inline elements parsed", `got ${embedded.length}`)
	assert(
		embedded[0].command === "coordinate" && embedded[0].name === "a",
		"coordinate (a) has command 'coordinate'",
		`got ${JSON.stringify({ command: embedded[0]?.command, name: embedded[0]?.name })}`
	)
	assert(
		embedded[1].command === "node" && embedded[1].name === "lbl",
		"node (lbl) has command 'node'",
		`got ${JSON.stringify({ command: embedded[1]?.command, name: embedded[1]?.name })}`
	)
}

summary("Parser: intersection keeps anchors on both sides")
{
	const src = "\\draw (oa.out |- R1.north) -- (Q1.C -| ic.pin 15);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const coords = doc.statements[0].elements.filter((e) => e.kind === "coord").map((e) => e.coord)
	assert(
		coords.length === 2 && coords.every((c) => c.kind === "intersection"),
		"Both parse as intersections",
		`got ${JSON.stringify(coords.map((c) => c.kind))}`
	)
	assert(
		coords[0].xFrom === "oa" &&
			coords[0].xAnchor === "out" &&
			coords[0].yFrom === "R1" &&
			coords[0].yAnchor === "north",
		"(oa.out |- R1.north): x from oa.out, y from R1.north",
		`got ${JSON.stringify(coords[0])}`
	)
	assert(
		coords[1].xFrom === "ic" &&
			coords[1].xAnchor === "pin 15" &&
			coords[1].yFrom === "Q1" &&
			coords[1].yAnchor === "C",
		"(Q1.C -| ic.pin 15): x from ic.pin 15, y from Q1.C",
		`got ${JSON.stringify(coords[1])}`
	)
	const plain = parseTikz("\\draw (A |- B) -- (0,0);", new DiagnosticsCollector("\\draw (A |- B) -- (0,0);"))
	const pc = plain.statements[0].elements[0].coord
	assert(
		pc.kind === "intersection" && pc.xAnchor === undefined && pc.yAnchor === undefined,
		"(A |- B) has no anchors",
		`got ${JSON.stringify(pc)}`
	)
}

summary("Parser: scope and environment names")
{
	const src =
		"\\begin{circuitikz}[scale=2]\n\\begin{scope}[shift={(3,0)}, rotate=90]\n\\draw (0,0) -- (1,0);\n\\end{scope}\n\\end{circuitikz}"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const kinds = doc.statements.map((s) => s.kind)
	assert(
		eqDeep(kinds, ["begin-tikzpicture", "begin-scope", "draw", "end-scope", "end-tikzpicture"]),
		"begin/scope/draw/end-scope/end parse in order",
		`got ${JSON.stringify(kinds)}`
	)
	assert(
		doc.statements[0].env === "circuitikz" && doc.statements[4].env === "circuitikz",
		"environment name is kept on begin and end"
	)
	const scopeOpts = doc.statements[1].options?.entries.map((e) => [e.key, e.value])
	assert(
		eqDeep(scopeOpts, [
			["shift", "{(3,0)}"],
			["rotate", "90"],
		]),
		"scope options are parsed",
		`got ${JSON.stringify(scopeOpts)}`
	)
	assert(!collector.all().some((d) => d.code === "parse-unknown-env"), "scope is no longer an unknown environment")
	assert(
		eqDeep(
			doc.environmentOptions?.entries.map((e) => [e.key, e.value]),
			[["scale", "2"]]
		),
		"scope options don't replace the picture's options"
	)
}

summary("Parser: pole options stay whole")
{
	const src = "\\draw (0,0) to[R, *-o] (2,0) to[C, -*] (4,0) to[short, o-] (6,0) to[L, od-os] (8,0);"
	const doc = parseTikz(src, new DiagnosticsCollector(src))
	const keys = doc.statements[0].elements.filter((e) => e.kind === "to").map((e) => e.options.entries[1].key)
	assert(eqDeep(keys, ["*-o", "-*", "o-", "od-os"]), "each pole option is one key", `got ${JSON.stringify(keys)}`)
}

// --- Macro expansion ------------------------------------------------------------------ //

const { expandMacros } = await import(`${rootSrc}/import/macroExpander.ts`)

summary("Macros: \\newcommand, \\def, arguments and optional defaults")
{
	const src = [
		"\\newcommand{\\Rin}{R_{in}}",
		"\\def\\gnd{node[ground]{}}",
		"\\newcommand{\\res}[2]{to[R, l=$#1$] (#2)}",
		"\\newcommand{\\opt}[2][1k]{to[R=#1] (#2)}",
		"\\draw (0,0) \\res{\\Rin}{2,0} \\gnd;",
		"\\draw (0,1) \\opt{3,1};",
		"\\draw (0,2) \\opt[10k]{3,2};",
	].join("\n")
	const r = expandMacros(src)
	const lines = r.text.split("\n")
	assert(lines.length === 7, "line count is unchanged", `got ${lines.length}`)
	assert(
		lines.slice(0, 4).every((l) => l.trim() === ""),
		"definitions are blanked"
	)
	assert(
		lines[4] === "\\draw (0,0) to[R, l=$R_{in}$] (2,0) node[ground]{};",
		"arguments and nested macros expand",
		`got ${lines[4]}`
	)
	assert(lines[5] === "\\draw (0,1) to[R=1k] (3,1);", "optional argument uses its default", `got ${lines[5]}`)
	assert(lines[6] === "\\draw (0,2) to[R=10k] (3,2);", "optional argument can be given", `got ${lines[6]}`)
	assert(
		eqDeep([...r.used].sort(), ["Rin", "gnd", "opt", "res"]),
		"used macros are reported",
		`got ${JSON.stringify(r.used)}`
	)
	assert(r.problems.length === 0, "no problems", JSON.stringify(r.problems))
}

summary("Macros: multi-line bodies keep later lines in place; comments and recursion")
{
	const src = "\\newcommand{\\two}{\\draw (0,0) -- (1,0);\n\\draw (1,0) -- (1,1);}\n\\two\n\\draw (5,5) -- (6,5);"
	const r = expandMacros(src)
	const lines = r.text.split("\n")
	assert(lines.length === 4, "line count is unchanged", `got ${lines.length}`)
	assert(
		lines[2] === "\\draw (0,0) -- (1,0); \\draw (1,0) -- (1,1);",
		"a multi-line body goes on one line",
		`got ${lines[2]}`
	)
	assert(lines[3] === "\\draw (5,5) -- (6,5);", "the next statement stays on its own line")

	const commented = expandMacros("% \\newcommand{\\x}{y}\n\\draw (0,0) -- (1,0);")
	assert(commented.definitions.length === 0, "a definition in a comment is ignored")

	const loop = expandMacros("\\def\\loop{\\loop}\n\\loop")
	assert(loop.problems.length === 1, "a macro that uses itself stops with one problem", JSON.stringify(loop.problems))

	for (const body of ["\\a\\a", "x \\a\\a\\a"]) {
		const grows = expandMacros(`\\def\\a{${body}}\n\\a`)
		assert(
			grows.problems.length === 1 && grows.text.length <= 200_100,
			"a macro that doubles itself stops early",
			`${grows.text.length} characters, ${JSON.stringify(grows.problems)}`
		)
	}

	const none = "\\draw (0,0) to[R] (2,0);"
	assert(expandMacros(none).text === none, "source without macros is returned unchanged")

	const missing = expandMacros("\\newcommand{\\two}[2]{#1 #2}\n\\two{a}")
	assert(
		missing.problems.length === 1 && missing.text.includes("\\two"),
		"a missing argument is reported and left in place",
		JSON.stringify(missing)
	)
}

// --- The Designer's own export --------------------------------------------------------- //

summary("Parser: chained label and text nodes after a \\node")
{
	const src =
		"\\node[shape=rectangle, draw, minimum width=2cm](N1) at (3.125, 7.75){} node[anchor=north] at ([xshift=-0.59cm, yshift=0.2cm]N1.north east){$a$} node[anchor=east, align=right, text width=1cm, inner sep=6pt] at (3.125, 9.875){\\textcolor{rgb,255:red,1;green,2;blue,3}{text}};\n\\draw (0, 0) -- (1, 0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const node = doc.statements[0]
	assert(doc.statements.length === 2 && node.kind === "node", "the chained nodes stay in one statement")
	assert(node.chained.length === 2, "two chained nodes", `got ${node.chained.length}`)
	const label = node.chained[0]
	assert(
		label.at.kind === "named" && label.at.name === "N1" && label.at.anchor === "north east",
		"the label refers to N1.north east",
		JSON.stringify(label.at)
	)
	assert(
		eqDeep(
			label.at.shift.map((e) => [e.key, e.value]),
			[
				["xshift", "-0.59cm"],
				["yshift", "0.2cm"],
			]
		),
		"the shift inside the coordinate is kept",
		JSON.stringify(label.at.shift)
	)
	assert(label.label === "$a$", "the label text is kept")
	const text = node.chained[1]
	assert(text.at.kind === "xy" && text.at.x === 3.125 && text.at.y === 9.875, "the text node has its own position")
	assert(!collector.all().some((d) => d.code === "parse-missing-semicolon"), "no missing ';' warning")
}

summary("Parser: shifted point coordinates, cycle, and inline nodes with at")
{
	const src =
		"\\draw[line width=4.1pt] (1, 2) -- (3, 2) -- (2, 4) -- cycle node[anchor=north] at ([yshift=-0.64cm]2, 3){$p$};"
	const doc = parseTikz(src, new DiagnosticsCollector(src))
	const els = doc.statements[0].elements
	const kinds = els.map((e) => e.kind)
	assert(
		eqDeep(kinds, ["coord", "connector", "coord", "connector", "coord", "connector", "cycle", "embedded-node"]),
		"cycle is its own path element",
		JSON.stringify(kinds)
	)
	const node = els[7]
	assert(node.at.kind === "xy" && node.at.x === 2 && node.at.y === 3, "the inline node has an at position")
	assert(
		eqDeep(
			node.at.shift.map((e) => [e.key, e.value]),
			[["yshift", "-0.64cm"]]
		),
		"a point coordinate keeps its shift"
	)
}

summary("Lexer: current keys with a direction stay one key")
{
	const src = "\\draw (0,0) to[R, i<_=$i$, i>^=$j$, v^>=$v$] (2,0);"
	const collector = new DiagnosticsCollector(src)
	const doc = parseTikz(src, collector)
	const keys = doc.statements[0].elements.find((e) => e.kind === "to").options.entries.map((e) => e.key)
	assert(eqDeep(keys, ["R", "i<_", "i>^", "v^>"]), "i<_, i>^ and v^> are single keys", JSON.stringify(keys))
	assert(!collector.all().some((d) => d.code === "lex-illegal"), "no unrecognised character warnings")
}

const style = await import(`${rootSrc}/import/tikzStyle.ts`)

summary("Styles: colours, text colour, math, escapes, dash patterns")
{
	assert(style.tikzColorToCss("{rgb,255:red,101;green,31;blue,31}") === "rgb(101,31,31)", "Designer rgb colour")
	assert(style.tikzColorToCss("red") === "rgb(255,0,0)", "xcolor base name")
	assert(style.tikzColorToCss("red!50") === "rgb(255,128,128)", "red!50 mixes with white")
	assert(style.tikzColorToCss("blue!40!black") === "rgb(0,0,102)", "blue!40!black mixes with black")
	assert(style.tikzColorToCss("rose!50") === undefined, "unknown colour names are not guessed")
	assert(style.cssToHex("rgb(200,30,30)") === "#c81e1e", "rgb to hex")

	const tc = style.splitTextColor("\\textcolor{rgb,255:red,67;green,176;blue,28}{this is $x$}")
	assert(
		tc.color === "rgb(67,176,28)" && tc.body === "this is $x$",
		"\\textcolor splits into colour and body",
		JSON.stringify(tc)
	)
	assert(style.splitTextColor("plain").body === "plain", "text without a colour is unchanged")

	assert(style.mathContent("$V_{CC}$") === "V_{CC}", "a single math run")
	assert(style.mathContent("$a$ and $b$") === undefined, "two math runs are not one label")

	const text = style.unescapeTikzText(
		"Line $x_0$\\\\second \\# \\% \\& \\_ \\{\\} \\textasciitilde \\textasciicircum \\textbackslash"
	)
	assert(text === "Line $x_0$\nsecond # % & _ {} ~ ^ \\", "Designer text escapes are undone", JSON.stringify(text))

	assert(eqDeep(style.dashPatternRatios("{on 3.3pt off 13.2pt}", 3.3), [1, 4]), "dash pattern in line widths")
	assert(style.dashPatternRatios("{off 1pt on 2pt}", 1) === undefined, "a pattern must start with on")
	assert(Math.abs(style.convertDimension({ value: 1, unit: "cm" }, "pt") - 28.3465) < 1e-3, "cm to pt")
}

// --- Transformer: voltage settings ------------------------------------------------------- //

summary("Transformer: voltage settings of components with a value of their own")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	const { components } = transformTikz(`
		\\draw (0,0) to[european resistor, v=$a$, bipoles/generic/voltage/bump b=1.5, /tikz/circuitikz/bipoles/generic/voltage/distance from node=0] (3,0);
		\\draw (0,0) to[european resistor, v=$b$, voltage/bump b=3, voltage/distance from node=0.2] (3,0);
		\\draw (0,0) to[american resistor, v=$c$, voltage/bump b=3, voltage/distance from node=0.2] (3,0);
		\\draw (0,0) to[open, v=$d$, bipoles/open/voltage/distance from node=0.5] (3,0);`)
	const expected = [
		["the keys of the component", { label: "a", dist: 0, bump: 1.5 }],
		["CircuiTikZ ignores the general keys", { label: "b" }],
		["the general keys of other components", { label: "c", dist: 0.2, bump: 3 }],
		["open", { label: "d", dist: 0.5 }],
	]
	expected.forEach(([label, voltage], i) => {
		assert(eqDeep(components[i]?.voltage, voltage), label, `got ${JSON.stringify(components[i]?.voltage)}`)
	})
}

// --- Transformer: anchors of nodes ------------------------------------------------------- //

// All nodes are compared with LaTeX by tools/ctikz-transpile/dev/importanchors.ts, the numbers here are LaTeX's, too.
summary("Transformer: anchors of named nodes")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	const { components } = transformTikz(`
		\\node[nmos] (A) at (0,0) {};
		\\draw (A.D) -- (9,0);
		\\node[nmos, rotate=90] (B) at (1,0) {};
		\\draw (B.D) -- (9,0);
		\\node[nmos, xscale=-2, yscale=2] (C) at (0,0) {};
		\\draw (C.G) -- (9,0);
		\\node[nmos, anchor=G] (D) at (0,0) {};
		\\draw (D.S) -- (9,0);
		\\draw (A.G |- A.S) -- (9,0);
		\\coordinate (P) at (1,1);
		\\draw (P.north) -- (9,0);
		\\node[transformer, circuitikz/quadpoles style=inline] (E) at (0,0) {};
		\\draw (E.A1) -- (9,0);
		\\node[nmos, bodydiode] (F) at (0,0) {};
		\\draw (F.bodyCout) -- (9,0);`)
	const starts = components.filter((c) => c.type === "wire").map((c) => c.points[0])
	const cm = 96 / 2.54
	const expected = [
		["a pin", 0, -29.102],
		["a pin of a rotated node", cm - 29.102, 0],
		["a pin of a mirrored and scaled node", 74.078, 0],
		["a pin of a node placed with anchor=G", 37.039, 29.102],
		["an intersection of two pins", -37.039, 29.102],
		["an anchor of a coordinate", cm, -cm],
		["a pin which an option moves", -15.874, -39.685],
		["an anchor which an option adds, without its spaces", 11.112, -17.461],
	]
	assert(starts.length === expected.length, "each wire is imported", `got ${starts.length}`)
	expected.forEach(([label, x, y], i) => {
		const p = starts[i]
		assert(p && Math.hypot(p.x - x, p.y - y) < 0.01, label, `got ${JSON.stringify(p)}, expected ${x}, ${y}`)
	})
}

// --- Transformer: global defaults -------------------------------------------------------- //

summary("Transformer: global defaults")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	const draw = "\\draw (0,0) to[R] (2,0);"
	for (const [source, expected] of [
		[draw, undefined],
		[`\\ctikzset{voltage dir=RP, label/align=rotate}\n${draw}`, { "voltage dir": "RP", "label/align": "rotate" }],
		[`\\begin{circuitikz}[american voltages]\n${draw}\n\\end{circuitikz}`, { voltage: "american" }],
		[`\\ctikzset{voltage=raised}\n${draw}`, { voltage: "raised" }],
		// any key the drawing knows, with off keys, numbers, choices and colors
		[
			`\\ctikzset{resistors/scale=1.5, nobodydiode, thyristor style=compact, RF/fill={rgb,255:red,1;green,2;blue,3}}\n${draw}`,
			{
				"resistors/scale": 1.5,
				"bodydiode": false,
				"thyristor style": "compact",
				"RF/fill": "rgb,255:red,1;green,2;blue,3",
			},
		],
		[`\\ctikzset{/tikz/circuitikz/tr circle, unknown key=3}\n${draw}`, { "tr circle": true }],
	]) {
		const { defaults } = transformTikz(source)
		assert(
			eqDeep(defaults, expected),
			`${JSON.stringify(source)} gives ${JSON.stringify(expected)}`,
			`got ${JSON.stringify(defaults)}`
		)
	}
}

// --- Transformer: on/off options that are off ------------------------------------------- //

summary("Transformer: on/off options that are off")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	for (const [source, expected] of [
		["\\node[nmos, bodydiode] at (0,0) {};", { bodydiode: true }],
		["\\node[nmos, nobodydiode] at (0,0) {};", { bodydiode: false }],
		["\\node[npn, tr circle=false, nosolderdot] at (0,0) {};", { "tr circle": false }],
		["\\draw (0,0) to[rmeter, straight instruments] (2,0);", { "rotated instruments": false }],
		["\\node[nmos] at (0,0) {};", undefined],
	]) {
		const { components } = transformTikz(source)
		const options = components.find((c) => c.type === "node" || c.type === "path")?.options
		assert(
			eqDeep(options, expected),
			`${JSON.stringify(source)} gives ${JSON.stringify(expected)}`,
			`got ${JSON.stringify(options)}`
		)
	}
}

// --- Transformer: line width and thickness of symbols ----------------------------------- //

summary("Transformer: line width and thickness of symbols")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	const R = "american resistor"
	const thickness = (value) => ({ "resistors/thickness": value })
	for (const [source, lineWidth, options, reported = 0] of [
		// on the path or the node: the whole component
		[`\\draw[line width=2pt] (0,0) to[${R}] (2,0);`, "2pt"],
		[`\\draw[thick] (0,0) to[${R}] (2,0);`, "0.8pt"],
		[`\\draw[line width=0.4pt] (0,0) to[${R}] (2,0);`],
		["\\node[npn, line width=1pt] at (0,0) {};", "1pt"],
		["\\draw[line width=1pt] (0,0) node[npn]{};", "1pt"],
		["\\draw[line width=1pt] (0,0) node[npn, thin]{};"],
		["\\draw[line width=2pt] (0,0) to[short, *-o] (2,0);", "2pt"],
		["\\draw[line width=2pt] (0,0) to[open, v=$u$] (2,0);", "2pt"],
		["\\draw (0,0) to[short, *-o] (2,0);"],
		// the thickness of the symbol, as the app exports it
		[`\\draw[line width=1pt] (0,0) to[${R}, resistors/thickness=4] (2,0);`, "1pt", thickness(4)],
		[
			"\\node[npn, line width=1pt, circuitikz/transistors/thickness=4] at (0,0) {};",
			"1pt",
			{ "transistors/thickness": 4 },
		],
		// a line width of only the symbol becomes its thickness, relative to the path
		[`\\draw (0,0) to[${R}, line width=2pt] (2,0);`, undefined, thickness(10)],
		[`\\draw[line width=1pt] (0,0) to[${R}, line width=2pt] (2,0);`, "1pt", thickness(4)],
		[`\\draw (0,0) to[${R}, resistors/thickness=1, line width=2pt] (2,0);`, undefined, thickness(5)],
		[`\\ctikzset{bipoles/thickness=3}\\draw (0,0) to[${R}, line width=2pt] (2,0);`, undefined, thickness(15)],
		[`\\ctikzset{resistors/thickness=1}\\draw (0,0) to[${R}, line width=2pt] (2,0);`, undefined, thickness(5)],
		// not possible: thickness of another class, a symbol without a thickness
		[`\\draw (0,0) to[${R}, diodes/thickness=4] (2,0);`, undefined, undefined, 1],
		["\\draw (0,0) to[empty varcap, line width=2pt] (2,0);", undefined, undefined, 1],
	]) {
		const { components, diagnostics } = transformTikz(source)
		const component = components.find((c) => c.type === "node" || c.type === "path")
		const got = [
			component?.lineWidth,
			component?.options,
			diagnostics.filter((d) => d.code === "unsupported-option").length,
		]
		assert(
			eqDeep(got, [lineWidth, options, reported]),
			`${JSON.stringify(source)} gives ${JSON.stringify([lineWidth, options, reported])}`,
			`got ${JSON.stringify(got)}`
		)
	}
}

// --- Transformer: name and color of short and open --------------------------------------- //

summary("Transformer: name and color of short and open")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	const u = { voltage: { label: "u" } }
	const i = { current: { label: "i" } }
	const red = "rgb(255,0,0)"
	for (const [source, expected, reported = 0] of [
		["\\draw (0,0) to[short, i=$i$, name=S] (2,0);", { id: "short", name: "S", ...i }],
		["\\draw (0,0) to[open, v=$u$, name=O] (2,0);", { id: "open", name: "O", ...u }],
		["\\draw (0,0) to[short, name=S] (2,0);", { id: "short", name: "S" }],
		// as the app exports it
		["\\draw[draw={rgb,255:red,255;green,0;blue,0}] (0,0) to[short, *-o] (2,0);", { id: "short", drawColor: red }],
		["\\draw[red] (0,0) to[open, v=$u$] (2,0);", { id: "open", drawColor: red, ...u }],
		// in LaTeX, the line stays black
		["\\draw (0,0) to[short, i=$i$, color=red] (2,0);", { id: "short", ...i }, 1],
	]) {
		const { components, diagnostics } = transformTikz(source)
		const { type, points, poles, ...got } = components[0]
		// written in different ways
		if (got.drawColor) got.drawColor = `rgb(${got.drawColor.match(/\d+/g).join()})`
		const notes = diagnostics.filter((d) => d.code === "unsupported-option").length
		const equal = Object.keys({ ...got, ...expected }).every((key) => eqDeep(got[key], expected[key]))
		assert(type === "path" && equal && notes === reported, source, `got ${JSON.stringify([components[0], notes])}`)
	}
}

// --- Transformer: voltage keys that a component ignores --------------------------------- //

summary("Transformer: voltage keys that a component ignores")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	for (const [name, key, ownKey] of [
		["open", "voltage/distance from node", "bipoles/open/voltage/distance from node"],
		["generic", "voltage/bump b", "bipoles/generic/voltage/bump b"],
		["american resistor", "voltage/distance from node", undefined],
	]) {
		const { diagnostics } = transformTikz(`\\draw (0,0) to[${name}, v=$u$, ${key}=0.2] (2,0);`)
		const notes = diagnostics.filter((d) => /option/.test(d.code)).map((d) => [d.code, d.suggestion])
		const expected = ownKey ? [["option-without-effect", `This component has a key of its own: ${ownKey}.`]] : []
		assert(eqDeep(notes, expected), `${key} of ${name}`, `got ${JSON.stringify(notes)}`)
	}
}

// --- Transformer: rotate on path components ---------------------------------------------- //

summary("Transformer: rotate on path components")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	for (const [code, warnings] of [
		["\\draw (0,0) to[R, rotate=30] (2,0);", 1],
		["\\draw (0,0) to[R, rotate=0] (2,0);", 0],
		["\\draw[rotate=30] (0,0) to[R] (2,0);", 0],
		["\\draw[R, rotate=30] (0,0) to (2,0);", 0],
	]) {
		const { diagnostics } = transformTikz(code)
		const found = diagnostics.filter((d) => d.code === "ignored-rotation").length
		assert(found === warnings, code, `got ${JSON.stringify(diagnostics)}`)
	}
}

// --- Transformer: box and boxed are the same option -------------------------------------- //

summary("Transformer: box and boxed are the same option")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	for (const [code, option] of [
		["\\draw (0,0) to[amp, box] (2,0);", "boxed"],
		["\\draw (0,0) to[amp, boxed] (2,0);", "boxed"],
		["\\draw (0,0) to[vco, boxed] (2,0);", "box"],
		["\\node[mixer, boxed only] at (0,0) {};", "box only"],
	]) {
		const result = transformTikz(code)
		const text = JSON.stringify(result)
		const unsupported = result.diagnostics.some((d) => d.code === "unsupported-option")
		assert(text.includes(`"options":{"${option}":true}`) && !unsupported, code, `got ${text}`)
	}
}

// --- Transformer: unknown symbols are reported -------------------------------------------- //

summary("Transformer: unknown symbols are reported")
{
	const { transformTikz } = await import(`${rootSrc}/import/tikzTransformer.ts`)
	for (const [code, unknown] of [
		["\\node[oscopeshape, num pins=12] at (0,0) {IC1};", "oscopeshape"],
		["\\node[num pins=12, oscopeshape, anchor=west] at (0,0) {IC1};", "oscopeshape"],
		["\\node[shape=oscopeshape] at (0,0) {IC1};", "oscopeshape"],
		["\\draw (0,0) node[oscopeshape]{IC1} to[R] (2,0);", "oscopeshape"],
		["\\node[oscopeshape] at (0,0) {};", "oscopeshape"],
		// a text with placement and style only
		["\\node at (0,0) {A};"],
		["\\node[above left, xshift=2mm, red, thick, dashed, sloped, font=\\small] at (0,0) {A};"],
		["\\node[rose!50, align=center, text width=2cm, rotate=90] at (0,0) {A};"],
		["\\draw (0,0) to[R] (2,0) node[midway, above]{A};"],
		["\\node[draw, rounded corners] at (0,0) {A};"],
		["\\node[nmos] at (0,0) {A};"],
	]) {
		const { diagnostics } = transformTikz(code)
		const found = diagnostics.filter((d) => d.code === "transform-unknown-node-symbol")
		const ok = unknown ? found.length === 1 && found[0].message.includes(`'${unknown}'`) : found.length === 0
		assert(ok, `${code} reports ${unknown ?? "nothing"}`, `got ${JSON.stringify(found.map((d) => d.message))}`)
	}
}

// --- Done -------------------------------------------------------------------------------- //

console.log(`\n${passes} passed, ${failures} failed`)
if (failures > 0) process.exit(1)
