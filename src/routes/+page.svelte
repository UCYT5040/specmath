<script lang="ts">
	import { tracks, type TrackInfo } from '#lib/tracks.ts';
	import TrackInfoDisplay from '#lib/components/TrackInfoDisplay.svelte';
	import Track from '#lib/components/Track.svelte';
	import { AudioPlayer, initCache } from '#lib/audio.svelte.ts';
	import { onMount } from 'svelte';

	onMount(() => {
		initCache();
	});

	// By path
	let selectedTracks: TrackInfo[] = $state([]);
	const players: AudioPlayer[] = [];

	function registerPlayer(player: AudioPlayer) {
		players.push(player);
		return () => {
			const index = players.indexOf(player);
			if (index !== -1) players.splice(index, 1);
		};
	}

	function playAll() {
		for (const player of players) void player.play(false);
	}

	// While several stems are playing, every playhead follows the one whose audio begins earliest.
	function playlistPlayhead(): number | null {
		let playing = 0;
		let leader: AudioPlayer | undefined;
		let earliestStart = Infinity;
		for (const player of players) {
			if (!player.playing) continue;
			playing++;
			const start = player.playbackStart();
			if (start == null || start >= earliestStart) continue;
			earliestStart = start;
			leader = player;
		}
		if (playing < 2 || !leader) return null;
		return leader.playbackTime();
	}
</script>

<main class="main">
	<section>
		{#each tracks as track, i (i)}
			<TrackInfoDisplay {track} onAdd={(trackInfo) => selectedTracks.push(trackInfo)} />
		{/each}
	</section>
	<section>
		<button onclick={playAll}>Play All</button>
		{#each selectedTracks as track, i (i)}
			<Track {track} {registerPlayer} {playlistPlayhead} />
		{/each}
	</section>
</main>

<style>
	.main {
		display: flex;
	}
</style>
