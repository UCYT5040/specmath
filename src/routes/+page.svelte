<script lang="ts">
	import { tracks, type TrackInfo } from '#lib/tracks.ts';
	import { examples } from '#lib/examples.ts';
	import TrackInfoDisplay from '#lib/components/TrackInfoDisplay.svelte';
	import Track from '#lib/components/Track.svelte';
	import { AudioPlayer, initCache, type ModalityFunction } from '#lib/audio.svelte.ts';
	import { onMount } from 'svelte';

	onMount(() => {
		initCache();
	});

	interface EditorStem {
		id: number;
		track: TrackInfo;
		funcs: ModalityFunction[];
	}

	let nextEditorId = 1;
	let editorStems: EditorStem[] = $state([]);
	const players: AudioPlayer[] = [];

	function addTrack(track: TrackInfo) {
		editorStems.push({
			id: nextEditorId++,
			track,
			funcs: [{ modality: 'gain', expression: 'x', enabled: true }]
		});
	}

	function loadExample(event: Event) {
		const select = event.currentTarget as HTMLSelectElement;
		const example = examples.find((item) => item.id === select.value);
		select.value = '';
		if (!example) return;
		editorStems = example.stems.map((stem) => ({
			id: nextEditorId++,
			track: stem.track,
			funcs: stem.funcs.map((step) => ({ ...step }))
		}));
	}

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
	<section class="track-list">
		{#each tracks as track, i (i)}
			<TrackInfoDisplay {track} onAdd={addTrack} />
		{/each}
	</section>
	<section>
		<button onclick={playAll}>Play All</button>
		<select aria-label="Examples" onchange={loadExample}>
			<option value="">Examples</option>
			{#each examples as example (example.id)}
				<option value={example.id}>{example.name}</option>
			{/each}
		</select>
		{#each editorStems as stem (stem.id)}
			<Track track={stem.track} initialFuncs={stem.funcs} {registerPlayer} {playlistPlayhead} />
		{/each}
	</section>
</main>

<style>
	.main {
		display: flex;
		align-items: flex-start;
		gap: 1.5rem;
	}

	.track-list {
		display: grid;
		align-content: start;
		position: sticky;
		top: 0;
		max-height: calc(100vh - 16px);
		overflow-y: auto;
	}
</style>
