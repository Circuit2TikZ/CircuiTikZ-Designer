import { CircuitComponent, Currentable, defaultStroke, LineBipoleComponent, LineBipoleSaveObject } from "../internal"

/** A wire which can have poles, a label and a current */
export class ShortComponent extends Currentable(LineBipoleComponent) {
	private static jsonID = "short"
	static {
		CircuitComponent.jsonSaveMap.set(ShortComponent.jsonID, ShortComponent)
	}

	constructor() {
		super("short", "Short", { color: defaultStroke, width: 0.5 })
	}

	public toJson(): LineBipoleSaveObject {
		return { ...super.toJson(), type: ShortComponent.jsonID }
	}

	protected applyJson(saveObject: LineBipoleSaveObject): void {
		super.applyJson(saveObject)
		this.finishLoading()
	}

	public static fromJson(saveObject: LineBipoleSaveObject): ShortComponent {
		return new ShortComponent()
	}

	public copyForPlacement(): ShortComponent {
		return new ShortComponent()
	}
}
