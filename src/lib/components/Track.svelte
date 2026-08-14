<script lang="ts">
	import type { TrackInfo } from '$lib/tracks';
	import { AudioPlayer, type ModalityGraph } from '$lib/audio.svelte';
	import { onMount } from 'svelte';
	import Graph from './Graph.svelte';

	let { track }: { track: TrackInfo } = $props();

	let player: AudioPlayer | null = $state(null);

	onMount(() => {
		player = new AudioPlayer(track.path);
		(async () => {
			if (player) {
				graph = await player.generateModalityGraph('gain');
			}
		})();
	});

	let graph: ModalityGraph | null = $state(null);
</script>

{#if graph}
	<Graph {graph} />
{/if}
