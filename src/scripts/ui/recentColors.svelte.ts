import type { Settings } from "../state/settings"

/** The colors that were picked last, for all color pickers */
class RecentColors {
	/** As #rrggbb, the newest first */
	public list = $state.raw<readonly string[]>([])
	private settings: Settings | null = null

	public connect(settings: Settings) {
		this.settings = settings
		this.update()
	}

	/** Another browser tab can have added some */
	public update() {
		this.list = this.settings?.recentColors ?? []
	}

	public add(color: string) {
		this.settings?.addRecentColor(color)
		this.update()
	}
}

export const recentColors = new RecentColors()
