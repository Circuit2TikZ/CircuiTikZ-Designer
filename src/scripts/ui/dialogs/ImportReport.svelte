<script lang="ts">
	import FileSaver from "file-saver"
	import type { ImportFormat } from "./importText"
	import { formatImportLog, type ImportDiagnostic, type ImportResult } from "../../import/diagnostics"
	import { Button } from "../components/button"
	import Dialog from "../components/dialog/Dialog.svelte"
	import Icon from "../components/Icon.svelte"

	/** What an import couldn't read, beside the source. @prop retry opens the import with the source again */
	let { retry }: { retry: (text: string, format: ImportFormat) => void } = $props()

	let isOpen = $state(false)
	let result = $state.raw<ImportResult | null>(null)
	let isRetrying = false
	let source = $state<HTMLTextAreaElement | null>(null)

	export function show(shown: ImportResult) {
		result = shown
		isRetrying = false
		isOpen = true
	}

	const SEVERITIES = {
		error: { order: 0, icon: "error", color: "text-destructive", noun: "error" },
		warning: { order: 1, icon: "warning", color: "text-amber-600 dark:text-amber-400", noun: "warning" },
		info: { order: 2, icon: "info", color: "text-primary", noun: "note" },
	}
	const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? "" : "s"}`

	const diagnostics = $derived(
		(result?.diagnostics ?? []).toSorted(
			(a, b) =>
				SEVERITIES[a.severity].order - SEVERITIES[b.severity].order ||
				(a.line ?? Infinity) - (b.line ?? Infinity)
		)
	)
	const counts = $derived(
		Object.entries(SEVERITIES)
			.map(([severity, { noun }]) => ({
				noun,
				number: diagnostics.filter((d) => d.severity === severity).length,
			}))
			.filter(({ number }) => number > 0)
			.map(({ noun, number }) => count(number, noun))
	)
	const headline = $derived(
		result?.components.length ? `Imported ${count(result.components.length, "component")}` : "Nothing was imported"
	)

	/** Selects the line in the source, or only the character if it is known */
	function showInSource({ line, column }: ImportDiagnostic) {
		const lines = source.value.split("\n")
		if (!line || line > lines.length) return
		const start = lines.slice(0, line - 1).reduce((length, each) => length + each.length + 1, 0)
		const end = start + lines[line - 1].length
		source.focus()
		if (column) source.setSelectionRange(Math.min(start + column - 1, end), Math.min(start + column, end))
		else source.setSelectionRange(start, end)
		// not every browser scrolls to the selection
		source.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(source).lineHeight))
	}
</script>

<Dialog
	id="importReportModal"
	title="Import report"
	bind:isOpen
	class="h-full max-w-6xl"
	onclose={() => {
		if (isRetrying) retry(result.sourceText, result.format)
		result = null
	}}>
	<p class="pb-3">
		<strong class="font-semibold">{headline}</strong>{#if counts.length > 0}: {counts.join(", ")}{/if}
	</p>
	<div class="grid min-h-96 flex-1 gap-4 max-md:grid-rows-2 md:min-h-48 md:grid-cols-2">
		<div class="flex min-h-0 flex-col" role="region" aria-label="Issues">
			<h3 class="pb-1.5 font-semibold">Issues</h3>
			<div id="importReportDiagnostics" class="min-h-0 flex-1 divide-y overflow-y-auto rounded-md border">
				{#each diagnostics as diagnostic (diagnostic)}
					{@render issue(diagnostic)}
				{/each}
			</div>
		</div>
		<div class="flex min-h-0 flex-col">
			<div class="flex items-baseline justify-between gap-2 pb-1.5">
				<h3 class="font-semibold">Source</h3>
				<span class="text-muted-foreground text-xs">Click an issue to see its line</span>
			</div>
			<textarea
				bind:this={source}
				class="border-input bg-background focus-visible:border-ring min-h-0 w-full flex-1 resize-none rounded-md border p-2 font-mono text-xs outline-none"
				aria-label="Source"
				spellcheck="false"
				readonly
				value={result?.sourceText}></textarea>
		</div>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => navigator.clipboard.writeText(formatImportLog(result))}>
			<Icon name="content_copy" size={22} />Copy log
		</Button>
		<Button
			variant="outline"
			onclick={() => {
				const log = new Blob([formatImportLog(result)], { type: "text/plain;charset=utf-8" })
				FileSaver.saveAs(log, "circuitikz-import-report.log")
			}}>
			<Icon name="download" size={22} />Download log
		</Button>
		<div class="flex-1"></div>
		<Button
			id="importReportRetry"
			variant="outline"
			onclick={() => {
				isRetrying = true
				isOpen = false
			}}>
			<Icon name="edit" size={22} />Fix and retry
		</Button>
		<Button onclick={() => (isOpen = false)}>Done</Button>
	{/snippet}
</Dialog>

{#snippet issue(diagnostic: ImportDiagnostic)}
	<button
		class="hover:bg-accent focus-visible:bg-accent flex w-full gap-2 px-3 py-2 text-left outline-none"
		onclick={() => showInSource(diagnostic)}>
		<span class={SEVERITIES[diagnostic.severity].color}>
			<Icon name={SEVERITIES[diagnostic.severity].icon} size={22} />
		</span>
		<span class="min-w-0 flex-1">
			<span class="sr-only">{SEVERITIES[diagnostic.severity].noun}:</span>
			<span class="block">{diagnostic.message}</span>
			{#if diagnostic.snippet}
				<code class="text-muted-foreground block text-xs break-words">{diagnostic.snippet}</code>
			{/if}
			{#if diagnostic.suggestion}
				<span class="text-muted-foreground block text-xs">{diagnostic.suggestion}</span>
			{/if}
		</span>
		{#if diagnostic.line !== undefined}
			<span class="text-muted-foreground shrink-0 text-xs">
				line {diagnostic.line}{#if diagnostic.column !== undefined}:{diagnostic.column}{/if}
			</span>
		{/if}
	</button>
{/snippet}
