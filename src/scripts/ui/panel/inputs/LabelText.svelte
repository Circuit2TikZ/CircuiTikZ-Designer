<script lang="ts">
	import { madeMath, mathOf, textProblem } from "../../../ctikz/latexText"
	import IconButton from "../../components/IconButton.svelte"
	import { fieldClass, type InputProps, shared, showUnlessTyping } from "./input"
	import Row from "./Row.svelte"

	let { rows, change, finish }: InputProps<"labelText"> = $props()
	/** Null if the components have different texts */
	const text = $derived(shared(rows, null))
	/** What an empty text becomes: most are formulas */
	let emptyIsMath = $state(true)
	/** Whether it is a formula while the user types: the second $ of `$R_1$` would change the field otherwise */
	let typedAsMath = $state<boolean | null>(null)
	const isMath = $derived(
		typedAsMath ?? (text === "" ? emptyIsMath : rows.every(({ value }) => mathOf(value) !== null))
	)
	/** A formula is shown without the $ signs around it */
	const shown = $derived(isMath ? (text ?? "").slice(1, -1) : (text ?? ""))
	const problem = $derived(text === null ? "" : textProblem(text))

	function toggle() {
		const next = !isMath
		emptyIsMath = next
		if (text !== "") {
			change((row) => row.set(next ? madeMath(row.value) : row.value.slice(1, -1)))
			finish()
		}
	}
</script>

<Row label="Text" tooltip={rows[0].tooltip ?? "LaTeX code, e.g. R_1 as a formula or Load $R_1$ as a text"}>
	<div class="w-full min-w-0">
		<div class="relative">
			<input
				class={[fieldClass, "pr-8 font-mono text-xs"]}
				type="text"
				aria-label={rows[0].label}
				aria-invalid={problem !== "" || undefined}
				placeholder={text === null ? "mixed" : ""}
				{@attach showUnlessTyping(shown)}
				onfocusin={() => (typedAsMath = isMath)}
				oninput={({ currentTarget: { value } }) =>
					change((row) => row.set(isMath && value !== "" ? `$${value}$` : value))}
				onkeydown={(event) => event.key === "Enter" && event.currentTarget.blur()}
				onfocusout={() => {
					typedAsMath = null
					finish()
				}} />
			<div class="absolute top-0.5 right-0.5">
				<IconButton
					label={isMath ? "A formula. Click for normal text." : "Normal text. Click for a formula."}
					size="icon-xs"
					side="left"
					pressed={isMath}
					disabled={text === null}
					onclick={toggle}>
					<span class="font-serif text-sm">$</span>
				</IconButton>
			</div>
		</div>
		{#if problem}<p class="text-destructive py-1 text-xs">{problem}</p>{/if}
	</div>
</Row>
