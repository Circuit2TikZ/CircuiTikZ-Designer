<script lang="ts">
	let { disabled, reset }: { disabled: boolean; reset: () => void } = $props()
</script>

<button
	type="button"
	class="btn btn-outline-secondary material-symbols-outlined px-2"
	title="Use the global default"
	aria-label="Use the global default"
	{disabled}
	onclick={reset}>
	restart_alt
</button>
