/**
 * The version of the save files that this app writes.
 *
 * Increase it whenever an older app would draw a file wrongly or lose something from it, also if a field is only
 * added: the older app then says so (isNewerSaveVersion) instead of failing silently. A conversion of older files is
 * only needed if existing fields change.
 */
export const currentSaveVersion = "0.1"

/** Whether a save file comes from a newer app, which this one can't read reliably. Later versions are whole numbers. */
export function isNewerSaveVersion(version: unknown): boolean {
	return Number(version) > Number(currentSaveVersion)
}
