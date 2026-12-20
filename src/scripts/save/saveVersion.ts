/**
 * The version of the save files that this app writes. The versions until v0.8.2 were "0.1", later ones are whole numbers.
 *
 * Increase it whenever an older app would draw a file wrongly or lose something from it, also if a field is only
 * added: the older app then says so (isNewerSaveVersion) instead of failing silently. If existing fields change, also
 * convert older files in convertSaveFile.ts.
 */
export const currentSaveVersion = 2

/** Whether a save file comes from a newer app, which this one can't read reliably. */
export function isNewerSaveVersion(version: unknown): boolean {
	return Number(version) > currentSaveVersion
}
