import { Tooltip } from "bootstrap"

export class Tooltips {
	private readonly tooltips = new Map<Element, Tooltip>()
	private tooltipsAreManual: boolean
	/** Creates the tooltips of new elements and removes the ones of elements that are gone */
	public update() {
		const isMobile = window.matchMedia("only screen and (max-width: 760px)").matches
		for (const [element, tooltip] of this.tooltips) {
			// Not the others: Bootstrap throws an error if a tooltip is disposed while it fades out
			if (!element.isConnected || isMobile !== this.tooltipsAreManual) {
				tooltip.dispose()
				this.tooltips.delete(element)
			}
		}
		this.tooltipsAreManual = isMobile
		for (const element of document.querySelectorAll(
			'[data-bs-toggle="tooltip"],[data-bs-toggle-second="tooltip"]'
		)) {
			if (!this.tooltips.has(element)) {
				const tooltip = new Tooltip(element, {
					fallbackPlacements: [], //always show them exactly where defined
					...(isMobile ? { trigger: "manual" } : { delay: { show: 1000, hide: 0 } }),
				})
				this.tooltips.set(element, tooltip)
			}
		}
	}
}
