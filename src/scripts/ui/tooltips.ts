import { Tooltip } from "bootstrap"

/** The tooltips of the old parts of the page, until they have the ones of `components/tooltip`, too */
export function initTooltips() {
	// on a small screen they would only be in the way, and there is no mouse
	if (window.matchMedia("only screen and (max-width: 760px)").matches) return
	const elements = document.querySelectorAll('[data-bs-toggle="tooltip"],[data-bs-toggle-second="tooltip"]')
	for (const element of elements) {
		new Tooltip(element, {
			fallbackPlacements: [], //always show them exactly where defined
			delay: { show: 1000, hide: 0 },
		})
	}
}
