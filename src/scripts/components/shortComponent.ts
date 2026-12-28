import type * as SVG from "@svgdotjs/svg.js"
import { BipoleSaveObject, Currentable, LineBipoleComponent } from "../internal"

/** A wire which can have a name, poles, a label and a current */
export class ShortComponent extends Currentable(LineBipoleComponent) {
	static {
		LineBipoleComponent.byId.set("short", ShortComponent)
	}

	constructor() {
		super("short", "Short", "var(--stroke-color)")
	}

	protected coloredElements(): SVG.Element[] {
		return [...super.coloredElements(), this.currentRendering].filter((element) => element)
	}

	protected applyJson(saveObject: BipoleSaveObject): void {
		super.applyJson(saveObject)
		this.finishLoading()
	}

	public copyForPlacement(): ShortComponent {
		return new ShortComponent()
	}
}
