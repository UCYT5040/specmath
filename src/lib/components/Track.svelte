<script lang="ts">
	import type { TrackInfo } from '$lib/tracks';
	import {
		AudioPlayer,
		compileExpression,
		compileSampleFunction,
		applyModalityToGraph,
		type ModalityGraph
	} from '$lib/audio.svelte';
	import { onMount } from 'svelte';
	import Graph from './Graph.svelte';

	let { track }: { track: TrackInfo } = $props();

	let player: AudioPlayer | null = $state(null);
	let originalGraph: ModalityGraph | null = $state(null);
	let graph: ModalityGraph | null = $state(null);

	let functionExpression: string = $state('x');

	onMount(() => {
		player = new AudioPlayer(track.path);
		(async () => {
			if (player) {
				originalGraph = await player.generateModalityGraph('gain', true);
				graph = originalGraph;
			}
		})();
	});

	function updateFunction() {
		if (player && originalGraph) {
			try {
				const sampleFn = compileSampleFunction(functionExpression);
				graph = applyModalityToGraph(originalGraph, 'gain', sampleFn);

				const bufferProcessor = compileExpression(functionExpression);
				player.setModality('gain', bufferProcessor);
			} catch (err) {
				console.error('Invalid expression:', err);
			}
		}
	}
</script>

{#if graph}
	<Graph {graph} />
{/if}

<div><span>f(x,t)=</span><input type="text" bind:value={functionExpression} /></div>
<button onclick={updateFunction}>Update</button>
<button onclick={() => player?.play()}>Play</button>

