import type { ChoiceEntry } from "./rows.ts"

/** The font size of the LaTeX document, `\documentclass[10pt]` */
export type DocumentFontSize = 10 | 11 | 12

export const DEFAULT_FONT_SIZE = "normalsize"

const KEYS = ["tiny", "scriptsize", "footnotesize", "small", "normalsize", "large", "Large", "LARGE", "huge", "Huge"]

/**
 * From size10.clo, size11.clo and size12.clo of LaTeX's standard classes, in pt. The exported code has the commands, e.g.
 * \footnotesize. So a text only has the intended size in a document with the font size that the circuit was made for.
 */
const SIZES: Record<DocumentFontSize, number[]> = {
	10: [5, 7, 8, 9, 10, 12, 14.4, 17.28, 20.74, 24.88],
	11: [6, 8, 9, 10, 10.95, 12, 14.4, 17.28, 20.74, 24.88],
	12: [6, 8, 10, 10.95, 12, 14.4, 17.28, 20.74, 24.88, 24.88],
}

/** The size commands of LaTeX without the backslash */
export const fontSizeEntries: ChoiceEntry[] = KEYS.map((key) => ({ key, name: key }))

/** In pt */
export const fontSizeOf = (key: string, document: DocumentFontSize): number => SIZES[document][KEYS.indexOf(key)]
