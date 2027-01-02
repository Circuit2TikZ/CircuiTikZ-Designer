import * as SVG from "@svgdotjs/svg.js"

/** Shows on the canvas where the next point of a component goes */
export class SnapCursor {
	private readonly cursor: SVG.Use

	constructor(layer: SVG.G) {
		const symbol = new SVG.Symbol(document.getElementById("snapCursor"))
		const { width, height } = symbol.viewbox()
		this.cursor = layer.use(symbol).id("snapCursorUse").addClass("pointerNone").size(width, height).hide()
	}

	public moveTo({ x, y }: SVG.Point) {
		this.cursor.center(x, y)
	}

	public set visible(visible: boolean) {
		if (visible) this.cursor.show()
		else this.cursor.hide()
	}
}
