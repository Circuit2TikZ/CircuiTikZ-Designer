import { Editor } from "../editor/editor"

/** The open circuit, for the controllers and the views. Will be passed to them when they don't use `internal.ts` any more. */
export const currentEditor = new Editor()
