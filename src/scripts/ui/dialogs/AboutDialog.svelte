<script lang="ts">
	import { version } from "../../../../package.json"
	import { Button } from "../components/button"
	import Dialog from "../components/dialog/Dialog.svelte"
	import Icon from "../components/Icon.svelte"

	let isOpen = $state(false)
	export const open = () => void (isOpen = true)
</script>

<Dialog id="aboutDialog" bind:isOpen class="max-w-2xl">
	{#snippet title()}
		About CircuiTi<i class="font-serif">k</i>Z Designer
		<span class="text-muted-foreground ml-1 text-xs font-normal">v{version}</span>
	{/snippet}
	<div class="[&_a]:text-primary space-y-3 [&_a]:underline [&_a]:underline-offset-2">
		<p>
			CircuiTi<i>k</i>Z-Designer is part of the Circuit2Ti<i>k</i>Z-Project which was started as a research
			project at the Institute of Electronics Engineering at the Friedrich-Alexander-Universit&auml;t
			Erlangen-N&uuml;rnberg. The goal was to create a GUI application for easy and fast drawing of circuits to be
			used in
			<a href="https://github.com/circuitikz/circuitikz">CircuiTi<i>k</i>Z</a>.
		</p>
		<p>
			If you find bugs or have suggestions, please feel free to contact us, preferably on
			<a href="https://github.com/Circuit2TikZ/CircuiTikZ-Designer" target="_blank">Github</a>.
		</p>
		<p>
			Fonts: the text on the canvas uses CMU Serif (<a href="./fonts/LICENSE-cmu-serif.txt" target="_blank">
				SIL Open Font License 1.1
			</a>), the icons are Material Symbols by Google (<a
				href="./fonts/LICENSE-material-symbols.txt"
				target="_blank">
				Apache License 2.0
			</a>).
		</p>
		<p>
			Formulas are rendered with
			<a href="https://www.mathjax.org/" target="_blank">MathJax</a> (<a
				href="./licenses/LICENSE-mathjax.txt"
				target="_blank">
				Apache License 2.0
			</a>).
		</p>
		<p>
			The circuit symbols are drawn with code translated from
			<a href="https://github.com/circuitikz/circuitikz" target="_blank">CircuiTi<i>k</i>Z</a> and
			<a href="https://github.com/pgf-tikz/pgf" target="_blank">PGF/Ti<i>k</i>Z</a> (<a
				href="./licenses/LICENSE-lppl-1.3c.txt"
				target="_blank">
				LaTeX Project Public License 1.3c
			</a>
			and/or GNU General Public License).
		</p>
		<p>
			The licenses of all third-party components are listed in the
			<a href="./licenses/THIRD-PARTY-NOTICES.txt" target="_blank">third-party notices</a>.
		</p>
		<p>&copy; 2023-2026 Philipp Wiedemann, Manuel Kirzinger, Christof Pfannenm&uuml;ller</p>
	</div>
	{#snippet footer()}
		<Button variant="outline" href="https://www.circuit2tikz.tf.fau.de/" target="_blank">
			<Icon name="home" size={18} />Circuit2TikZ
		</Button>
		<Button variant="outline" href="https://github.com/Circuit2TikZ/CircuiTikZ-Designer" target="_blank">
			<Icon name="code" size={18} />CircuiTikZ Designer on GitHub
		</Button>
	{/snippet}
</Dialog>
