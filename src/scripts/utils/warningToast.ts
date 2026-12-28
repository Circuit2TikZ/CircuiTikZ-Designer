import { Toast } from "bootstrap"

/** Shows a warning at the bottom of the window, which doesn't block anything and hides itself after a while */
export function showWarning(message: string) {
	const element = document.getElementById("warningToast")
	element.querySelector(".toast-body").textContent = message
	Toast.getOrCreateInstance(element, { delay: 12000 }).show()
}
