<script lang="ts">
	import { Button } from "../components/button"
	import Section from "./Section.svelte"

	/** @prop use shows an example as the code to import */
	let { use }: { use: (code: string) => void } = $props()

	const EXAMPLES: [title: string, code: string][] = [
		[
			"A simple voltage divider",
			String.raw`\begin{tikzpicture}
  \draw (0,0) to[V=$V_\text{in}$] (0,3)
              to[R=$R_1$]         (2,3)
              to[R=$R_2$]         (2,0) -- (0,0);
\end{tikzpicture}`,
		],
		[
			"Named points you can reuse",
			String.raw`\coordinate (A) at (0,0);
\coordinate (B) at (3,0);
\draw (A) to[R=1k] (B);`,
		],
		[
			"Transistors and other node symbols",
			String.raw`\node [nmos] (M1) at (0,0) {};
\node [pnp]  (Q1) at (3,0) {};`,
		],
		["Plain wires with bends", String.raw`\draw (0,0) -- (2,0) -| (4,2) |- (6,4);`],
	]
</script>

<div class="[&_code]:bg-muted [&_code]:rounded [&_code]:px-1 [&_code]:text-xs">
	<Section title="Formats">
		<div class="px-3 py-2">
			<p>There are two formats. The app finds out which one you have.</p>
			<ul class="list-disc space-y-1 pt-1 pl-5">
				<li><b>Save file</b>: what the <em>Save</em> button produced in version 0.7 or newer.</li>
				<li>
					<b>CircuiTi<i class="font-serif">k</i>Z code</b>: a picture from
					<code>{String.raw`\begin{tikzpicture}`}</code> to <code>{String.raw`\end{tikzpicture}`}</code>, or
					only some lines with <code>\draw</code> or <code>\node</code>. You can also paste a whole LaTeX
					file: its preamble is skipped, and the options of
					<code>{String.raw`\usepackage[european]{circuitikz}`}</code> are applied.
				</li>
			</ul>
		</div>
	</Section>
	<Section title="Examples">
		<div class="grid gap-3 p-3 md:grid-cols-2">
			{#each EXAMPLES as [title, code] (title)}
				<div class="flex flex-col rounded-md border">
					<div class="flex items-center justify-between py-1 pr-1 pl-2.5">
						{title}<Button variant="ghost" size="sm" onclick={() => use(code)}>Use</Button>
					</div>
					<pre
						class="bg-muted flex-1 rounded-b-md px-2.5 py-2 font-mono text-xs whitespace-pre-wrap">{code}</pre>
				</div>
			{/each}
		</div>
	</Section>
	<Section title="If something goes wrong">
		<p class="px-3 py-2">
			If a line can't be understood, only that line is skipped. Afterwards, a report lists all problems with their
			line and an explanation. Click one to see its line in your code.
		</p>
	</Section>
	<Section title="Limits">
		<p class="px-3 py-2">
			Code that this app exported comes back exactly as it was. Simple macros with <code>\newcommand</code> and
			<code>\def</code> are expanded, and anchors such as <code>(R1.north)</code> or <code>(Q1.B)</code> are at
			the exact point. Not supported are conditions (<code>\if</code>, <code>\else</code>), the positioning
			library (<code> right=of A </code>) and other drawings of TikZ (<code>plot</code>, <code>arc</code>,
			curves).
		</p>
	</Section>
</div>
