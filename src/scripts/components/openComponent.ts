import { CircuitComponent, Voltageable, LineBipoleComponent, LineBipoleSaveObject } from "../internal"

/** Nothing between two points: for poles, a label or a voltage */
export class OpenComponent extends Voltageable(LineBipoleComponent) {
	private static jsonID = "open"
	static {
		CircuitComponent.jsonSaveMap.set(OpenComponent.jsonID, OpenComponent)
	}

	constructor() {
		super("open", "Open", "none")
	}

	public toJson(): LineBipoleSaveObject {
		return { ...super.toJson(), type: OpenComponent.jsonID }
	}

	protected applyJson(saveObject: LineBipoleSaveObject): void {
		super.applyJson(saveObject)
		this.finishLoading()
	}

	public static fromJson(saveObject: LineBipoleSaveObject): OpenComponent {
		return new OpenComponent()
	}

	public copyForPlacement(): OpenComponent {
		return new OpenComponent()
	}
}
