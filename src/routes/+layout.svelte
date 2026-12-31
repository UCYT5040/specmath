<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';

	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}

<style>
	:global(body) {
		font-family: 'Noto Serif', 'Liberation Serif', Georgia, serif;
	}

	:global(button),
	:global(select) {
		font: inherit;
		background-color: #5a5a5a;
		color: #f2f2f2;
		border: 1px solid #484848;
		border-radius: 0.35rem;
		padding: 0.35em 0.75em;
	}
</style>
