/** Texts with formulas in $ signs, which labels and the texts in symbols are. What is right was checked with pdflatex. */
import test from "node:test"
import assert from "node:assert/strict"

const src = new URL("../../src/", import.meta.url).href
const { mathOf, textAsFormula, textProblem } = await import(`${src}scripts/ctikz/latexText.ts`)

test("a text is a formula if one pair of $ is around all of it", () => {
	for (const [text, formula] of [
		["$R_1$", "R_1"],
		["$$", ""],
		["$\\text{a $x$}$", "\\text{a $x$}"],
		// not valid, but it is being typed
		["$R_{2$", "R_{2"],
		["Load $R_1$", null],
		["$a$ and $b$", null],
		["$a\\$", "a\\"],
		["$", null],
		["", null],
	])
		assert.equal(mathOf(text), formula, text)
})

test("only what stops LaTeX is a problem", () => {
	for (const text of [
		"$\\text{a $x$}$",
		"\\textbf{a $x$}",
		"\\textcolor{red}{Load $x_1$}",
		"\\SI{5}{\\ohm}",
		"a~b",
		"\\small $x$",
	])
		assert.equal(textProblem(text), "", text)
	for (const text of ["R_1", "\\textbf{Q_1}", "$\\text{a $x}$", "a & b", "{x^2}"])
		assert.notEqual(textProblem(text), "", text)
})

test("texts are written for MathJax", () => {
	for (const [text, formula] of [
		["\\textbf{a $x$}", "\\textbf{a $x$}"],
		["\\textcolor{red}{Load $x$}", "\\textcolor{red}{\\text{Load }{x}}"],
		["\\textbf{A} {B}", "\\textbf{A}\\text{ }{\\text{B}}"],
		["\\small $x$", "\\small {x}"],
		// what is wrong is still shown
		["a$", "\\text{a}\\$ "],
		["{a", "\\{ \\text{a}"],
	])
		assert.equal(textAsFormula(text), formula, text)
})
