<script lang="ts">
	import { tracks } from '$lib/tracks';
	import TrackInfo from '$lib/components/TrackInfo.svelte';
	import { initCache } from '$lib/audio.svelte';
	import { onMount } from 'svelte';

	onMount(() => {
		initCache();
	});
</script>

<div>
	{#each tracks as track, i (i)}
		<TrackInfo {track} />
	{/each}
</div>
