const KEYS: Record<string, string> = { mod: "Ctrl/⌘", alt: "Alt/⌥", del: "Del" }

/** How a shortcut of a command is shown, e.g. "Ctrl/⌘+Shift+Z" */
export const shortcutText = (shortcut: string) =>
	shortcut
		.split("+")
		.map((key) => KEYS[key] ?? key[0].toUpperCase() + key.slice(1))
		.join("+")
