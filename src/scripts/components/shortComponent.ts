import { BipoleSaveObject, Currentable, defaultStroke, LineBipoleComponent } from "../internal"

/** A wire which can have poles, a label and a current */
export class ShortComponent extends Currentable(LineBipoleComponent) {
	static {
		LineBipoleComponent.byId.set("short", ShortComponent)
	}

	constructor() {
		super("short", "Short", { color: defaultStroke, width: 0.5 })
	}

	protected applyJson(saveObject: BipoleSaveObject): void {
		super.applyJson(saveObject)
		this.finishLoading()
	}

	public copyForPlacement(): ShortComponent {
		return new ShortComponent()
	}
}
