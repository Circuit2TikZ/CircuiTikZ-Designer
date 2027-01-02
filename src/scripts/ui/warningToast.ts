import { Toast } from "bootstrap"

/** Shows a warning at the bottom of the window, which doesn't block anything and stays until it is closed */
export function showWarning(message: string) {
	const element = document.getElementById("warningToast")
	element.querySelector(".toast-body").textContent = message
	Toast.getOrCreateInstance(element, { autohide: false }).show()
}
