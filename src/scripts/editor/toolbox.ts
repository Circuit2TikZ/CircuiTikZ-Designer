/** What the mouse or a finger does on the canvas. Only one tool is active. */
export interface Tool {
	readonly name: "select" | "place" | "erase" | "carry"
	/** Whether it gets the moves outside of the canvas, too */
	readonly followsOutside?: boolean

	start?(): void
	/** What it began ends, and what it changed until now stays and is an undo step */
	stop?(next: Tool): void

	/** The left button or one finger, on the canvas */
	down?(event: MouseEvent | TouchEvent): void
	move?(event: MouseEvent | TouchEvent): void
	/** Also without a `down`, e.g. if another tool was active then */
	up?(event: MouseEvent | TouchEvent, onCanvas: boolean): void
	/** The mouse is over another element of the canvas, or over none */
	hover?(element: Element | null): void
	/** There will be no `up`, e.g. because a second finger moves the canvas now */
	cancel?(): void
	/** Before an undo while the button is held: what was changed until now is the step to undo */
	closeStep?(): void

	/** The Enter key */
	finish?(): void
	rotate?(degrees: number): void
	flip?(horizontal: boolean): void
}

export class Toolbox {
	private current: Tool
	private readonly listeners = new Set<(active: Tool) => void>()

	constructor(first: Tool) {
		this.current = first
	}

	public get active(): Tool {
		return this.current
	}

	public switchTo(tool: Tool) {
		const previous = this.current
		if (tool === previous) return
		this.current = tool
		previous.stop?.(tool)
		tool.start?.()
		this.notify()
	}

	/** Calls the listener now and after each change */
	public subscribe(listener: (active: Tool) => void): () => void {
		this.listeners.add(listener)
		listener(this.current)
		return () => this.listeners.delete(listener)
	}

	/** Also if only the tool itself changed, e.g. it places something else now */
	public notify() {
		for (const listener of this.listeners) listener(this.current)
	}
}
