<script lang="ts">
	import parserXML from "@prettier/plugin-xml"
	import FileSaver from "file-saver"
	import * as prettier from "prettier"
	import {
		createSvgTemplate,
		svgColors,
		type SvgMode,
		type SvgPart,
		type SvgTemplate,
		withColors,
	} from "../../export/svg"
	import type { ViewSettings } from "../../state/viewSettings"
	import { Button } from "../components/button"
	import Dialog from "../components/dialog/Dialog.svelte"
	import Icon from "../components/Icon.svelte"
	import { Switch } from "../components/switch"
	import ColorPicker from "../panel/inputs/ColorPicker.svelte"
	import { fieldClass } from "../panel/inputs/input"
	import Segments from "../panel/inputs/Segments.svelte"

	/** Shows what is saved or exported, to copy it or save it in a file. @prop view has the name of the design */
	let { view }: { view: ViewSettings } = $props()

	const EXTENSIONS = {
		json: [".json", ".txt"],
		tikz: [".tikz", ".tex", ".pgf"],
		svg: [".svg", ".txt"],
	}

	let isOpen = $state(false)
	let format = $state<keyof typeof EXTENSIONS>("json")
	let extension = $state("")
	let text = $state("")
	let wasCopied = $state(false)

	let fileName = $state("")
	const nameOf = (name: string) => name.trim().replace(/[^a-z0-9]/gi, "_")
	const defaultName = $derived(nameOf($view.designName) || "Circuit")

	// The options of the SVG. Each mode has its own background, so that a light one is never used in the dark mode.
	let mode = $state<SvgMode>("light")
	let hasBackground = $state(false)
	let backgrounds = $state<Record<SvgMode, string>>({ light: svgColors.light.fill, dark: svgColors.dark.fill })
	/** Of the current export, so that other colors don't need a new one */
	let template: SvgTemplate
	/** Formatting takes a moment: only the last result counts */
	let lastRender = 0

	function show(newFormat: typeof format, newText: string) {
		format = newFormat
		extension = EXTENSIONS[newFormat][0]
		text = newText
		isOpen = true
	}
	export const showJson = (json: string) => show("json", json)
	export const showTikz = (code: string) => show("tikz", code)
	/** Nothing may be selected */
	export async function showSvg(parts: readonly SvgPart[]) {
		template = createSvgTemplate(parts)
		const svg = await render()
		if (svg !== null) show("svg", svg)
	}

	/** Null if it is outdated */
	async function render(): Promise<string | null> {
		const id = ++lastRender
		const svg = await prettier.format(withColors(template, mode, backgrounds[mode], hasBackground), {
			parser: "xml",
			plugins: [parserXML],
			tabWidth: 4,
			singleAttributePerLine: true,
			xmlWhitespaceSensitivity: "preserve",
		})
		return id === lastRender ? svg : null
	}
	async function update() {
		text = (await render()) ?? text
	}

	async function copy() {
		await navigator.clipboard.writeText(text)
		wasCopied = true
		setTimeout(() => (wasCopied = false), 2000)
	}
	function save() {
		const blob = new Blob([text], { type: "text/plain;charset=utf-8" })
		FileSaver.saveAs(blob, (nameOf(fileName) || defaultName) + extension)
	}
</script>

<Dialog id="exportModal" bind:isOpen class="max-w-5xl" onclose={() => (text = "")}>
	{#snippet title()}
		{#if format === "json"}
			Save
		{:else if format === "svg"}
			Export SVG
		{:else}
			Export CircuiTi<i class="font-serif">k</i>Z code
		{/if}
	{/snippet}
	{#if format === "svg"}
		<div class="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
			<div class="w-36">
				<Segments
					label="Colors"
					value={mode}
					entries={[
						{ key: "light", name: "Light" },
						{ key: "dark", name: "Dark" },
					]}
					choose={(key) => {
						mode = key as SvgMode
						void update()
					}} />
			</div>
			<label class="flex items-center gap-2">
				<Switch
					id="exportSVGBackgroundSwitch"
					bind:checked={
						() => hasBackground,
						(checked) => {
							hasBackground = checked
							void update()
						}
					} />
				Solid background
			</label>
			<!-- also without one: shapes are filled with it where they cover something -->
			<div class="flex items-center gap-2">
				Background color
				<div class="w-32">
					<ColorPicker
						label="Background color"
						color={backgrounds[mode]}
						text=""
						change={(color) => {
							backgrounds[mode] = color
							void update()
						}}
						finish={() => {}} />
				</div>
			</div>
		</div>
	{/if}
	<textarea
		id="exportedContent"
		class="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 min-h-24 w-full resize-none rounded-md border p-2 font-mono text-xs whitespace-pre outline-none focus-visible:ring-3"
		rows={text.split("\n").length + 1}
		spellcheck="false"
		aria-label="Content"
		bind:value={text}></textarea>
	{#snippet footer()}
		<Button id="copyExportedContent" variant="outline" onclick={copy}>
			<Icon name={wasCopied ? "check" : "content_copy"} size={22} />{wasCopied ? "Copied" : "Copy"}
		</Button>
		<div class="flex-1"></div>
		<input
			class={[fieldClass, "h-8 w-auto max-w-56 min-w-24 flex-1"]}
			aria-label="File name"
			placeholder={defaultName}
			bind:value={fileName} />
		<div class="w-36">
			<Segments
				label="File type"
				value={extension}
				entries={EXTENSIONS[format].map((name) => ({ key: name, name }))}
				choose={(key) => (extension = key)} />
		</div>
		<Button id="exportModalSave" onclick={save}><Icon name="save" size={22} />Save</Button>
	{/snippet}
</Dialog>
