/**
 * The version of the save files that this app writes. The versions until v0.8.2 were "0.1", later ones are whole numbers.
 *
 * Increase it whenever an older app would draw or export a file wrongly without noticing it. A new field or option
 * alone needs no new version: an older app keeps it, saves it again and names it in the import report. Then it refuses
 * the file (isNewerSaveVersion) instead of failing silently. If existing fields change, also convert older files in
 * convertSaveFile.ts.
 */
export const currentSaveVersion = 2

/** Whether a save file comes from a newer app, which this one can't read reliably. */
export function isNewerSaveVersion(version: unknown): boolean {
	return Number(version) > currentSaveVersion
}
