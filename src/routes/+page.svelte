<script lang="ts">
	import { tracks } from '$lib/tracks';
	import TrackInfo from '$lib/components/TrackInfo.svelte';
	import { initCache } from '$lib/audio.svelte';
	import { onMount } from 'svelte';

	onMount(() => {
		initCache();
	});

    // By path
    let chosenTracks: TrackInfo[] = $state([])
</script>

<main class="main">
	<section>
		{#each tracks as track, i (i)}
			<TrackInfo {track} onAdd={(trackInfo) => chosenTracks.push(trackInfo)} />
		{/each}
	</section>
    <section></section>
</main>

<style>
    .main {
        display: flex;
    }
</style>