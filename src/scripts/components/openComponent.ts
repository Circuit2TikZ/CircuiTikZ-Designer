import { BipoleSaveObject, Voltageable, LineBipoleComponent } from "../internal"

/** Nothing between two points: for poles, a label or a voltage */
export class OpenComponent extends Voltageable(LineBipoleComponent) {
	static {
		LineBipoleComponent.byId.set("open", OpenComponent)
	}

	constructor() {
		super("open", "Open", "none")
	}

	protected applyJson(saveObject: BipoleSaveObject): void {
		super.applyJson(saveObject)
		this.finishLoading()
	}

	public copyForPlacement(): OpenComponent {
		return new OpenComponent()
	}
}
