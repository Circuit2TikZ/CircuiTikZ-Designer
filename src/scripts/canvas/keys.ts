const isMac = navigator.userAgent.toUpperCase().includes("MAC")

/** Whether Control is pressed, or Command on a Mac */
export const isControl = ({ ctrlKey, metaKey }: MouseEvent | TouchEvent): boolean => ctrlKey || (isMac && metaKey)

/** Firefox and Safari on a computer have no `TouchEvent` */
export const isTouch = (event: Event): event is TouchEvent => Boolean(window.TouchEvent && event instanceof TouchEvent)
