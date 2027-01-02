<script lang="ts">
	import type { App } from "../../commands/app"
	import { detectFormat, formatOfFile, type ImportFormat, importText } from "./importText"
	import type { ImportResult } from "../../import/diagnostics"
	import { Button } from "../components/button"
	import Dialog from "../components/dialog/Dialog.svelte"
	import Icon from "../components/Icon.svelte"
	import * as Tabs from "../components/tabs"
	import Segments from "../panel/inputs/Segments.svelte"
	import ImportHelp from "./ImportHelp.svelte"

	/** For save files and CircuiTikZ code. @prop report is called if there is something to say about an import */
	let { app, report }: { app: App; report: (result: ImportResult) => void } = $props()

	let isOpen = $state(false)
	let tab = $state<"upload" | "paste" | "help">("upload")
	let files = $state<FileList | undefined>()
	let isDraggedOver = $state(false)
	let code = $state("")
	let format = $state<ImportFormat | "auto">("auto")
	let removeExisting = $state(false)
	/** Why nothing was imported */
	let problem = $state("")
	let codeField = $state<HTMLTextAreaElement | null>(null)
	/** To report when this dialog is gone: two at once would fight for the focus */
	let toReport: ImportResult | null = null

	const FORMAT_NAMES: Record<ImportFormat, string> = { json: "a save file", tikz: "CircuiTikZ code" }
	const file = $derived(files?.[0])
	const detected = $derived(tab === "paste" && format === "auto" ? detectFormat(code) : null)

	export function open(newTab: "upload" | "paste") {
		tab = newTab
		files = undefined
		format = "auto"
		problem = ""
		isOpen = true
	}
	/** Opens it with a text, to correct it */
	export function retry(text: string, newFormat: ImportFormat) {
		open("paste")
		code = text
		format = newFormat
	}

	async function run() {
		problem = ""
		if (tab === "upload" && !file) {
			problem = "Choose a file first."
			return
		}
		const text = tab === "upload" ? await file.text() : code
		if (!text.trim()) {
			problem = tab === "upload" ? "The file is empty." : "Paste something first."
			return
		}
		const chosen =
			tab === "upload" ? formatOfFile(file.name)
			: format === "auto" ? null
			: format
		const actual = chosen ?? detectFormat(text)
		if (!actual) {
			problem =
				"This is neither a save file nor CircuiTikZ code. A save file begins with “{” and contains “components”. " +
				"Code contains \\begin{tikzpicture}, or at least one line with \\draw or \\node."
			return
		}
		const result = importText(app, text, actual, { removeExisting })
		if (result.diagnostics.length > 0 || result.components.length === 0) toReport = result
		isOpen = false
	}
</script>

<Dialog
	id="loadModal"
	title="Open or import"
	bind:isOpen
	class="h-[48rem] max-w-4xl"
	focus={() => (tab === "paste" ? codeField : null)}
	onclose={() => {
		if (toReport) report(toReport)
		toReport = null
	}}>
	<Tabs.Root
		class="min-h-0 flex-1 gap-3"
		bind:value={
			() => tab,
			(chosen) => {
				tab = chosen as typeof tab
				problem = ""
			}
		}>
		<Tabs.List class="w-full shrink-0">
			<Tabs.Trigger value="upload">File</Tabs.Trigger>
			<Tabs.Trigger value="paste">Paste code</Tabs.Trigger>
			<Tabs.Trigger value="help">Help</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content value="upload" class="flex min-h-0">
			<!-- The input covers the whole area: it takes the dropped files itself -->
			<div
				class={[
					"has-focus-visible:border-ring relative flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-4 text-center",
					isDraggedOver ? "border-primary bg-accent" : "border-input hover:bg-accent/40",
				]}
				role="presentation"
				ondragenter={() => (isDraggedOver = true)}
				ondragleave={() => (isDraggedOver = false)}
				ondrop={() => (isDraggedOver = false)}>
				<span class="text-muted-foreground"><Icon name={file ? "draft" : "upload_file"} size={48} /></span>
				<span class="text-sm font-medium" id="load-message">
					{file?.name ?? "Drop a file here, or click to choose one"}
				</span>
				<span class="text-muted-foreground">
					{#if !file}
						A save file, or a text file with CircuiTi<i class="font-serif">k</i>Z code
					{:else}
						{{ json: "Save file", tikz: "CircuiTikZ code" }[formatOfFile(file.name)] ??
							"The format is detected when you open it"}
					{/if}
				</span>
				<input
					id="file-input"
					class="absolute inset-0 cursor-pointer opacity-0"
					type="file"
					aria-label="File"
					accept=".json,.txt,.tex,.tikz,.pgf"
					bind:files
					onchange={() => (problem = "")} />
			</div>
		</Tabs.Content>
		<Tabs.Content value="paste" class="flex min-h-0 flex-col gap-2">
			<div class="flex flex-wrap items-center gap-3">
				<div class="w-72">
					<Segments
						label="Format"
						value={format}
						entries={[
							{ key: "auto", name: "Detect" },
							{ key: "json", name: "Save file" },
							{ key: "tikz", name: "CircuiTikZ" },
						]}
						choose={(key) => (format = key as typeof format)} />
				</div>
				{#if detected}<span class="text-muted-foreground">Looks like {FORMAT_NAMES[detected]}</span>{/if}
			</div>
			<textarea
				id="pasteTextArea"
				bind:this={codeField}
				bind:value={code}
				oninput={() => (problem = "")}
				class="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 min-h-0 w-full flex-1 resize-none rounded-md border p-2 font-mono text-xs outline-none focus-visible:ring-3"
				aria-label="Code"
				spellcheck="false"
				placeholder={"Paste CircuiTikZ code or the content of a save file, e.g.\n\n" +
					"\\begin{tikzpicture}\n  \\draw (0,0) to[R, l=$R_1$] (2,0);\n\\end{tikzpicture}"}></textarea>
		</Tabs.Content>
		<Tabs.Content value="help" class="min-h-0 overflow-y-auto">
			<ImportHelp
				use={(example) => {
					code = example
					format = "auto"
					tab = "paste"
				}} />
		</Tabs.Content>
	</Tabs.Root>
	{#if problem}<p class="text-destructive pt-3" role="alert">{problem}</p>{/if}
	{#snippet footer()}
		<label class="flex items-center gap-2">
			<input id="loadCheckRemove" class="accent-primary size-4" type="checkbox" bind:checked={removeExisting} />
			Replace the circuit
		</label>
		<div class="flex-1"></div>
		<Button id="loadJSONButton" onclick={run} disabled={tab === "help"}>
			<Icon name="file_open" size={22} />Open
		</Button>
	{/snippet}
</Dialog>
