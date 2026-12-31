<script lang="ts">
	import { tracks, type TrackInfo } from '#lib/tracks.ts';
	import TrackInfoDisplay from '#lib/components/TrackInfoDisplay.svelte';
	import Track from '#lib/components/Track.svelte';
	import { initCache } from '#lib/audio.svelte.ts';
	import { onMount } from 'svelte';

	onMount(() => {
		initCache();
	});

	// By path
	let selectedTracks: TrackInfo[] = $state([]);
</script>

<main class="main">
	<section>
		{#each tracks as track, i (i)}
			<TrackInfoDisplay {track} onAdd={(trackInfo) => selectedTracks.push(trackInfo)} />
		{/each}
	</section>
	<section>
		{#each selectedTracks as track, i (i)}
			<Track {track} />
		{/each}
	</section>
</main>

<style>
	.main {
		display: flex;
	}
</style>
