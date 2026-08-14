<script lang="ts">
	import type { TrackInfo } from '$lib/tracks';
	import {
		AudioPlayer,
		compileExpression,
		type ModalityGraph,
		type ModalityProcessor
	} from '$lib/audio.svelte';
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

	let functionExpression: string = $state('x');

	async function setFunction(processor: ModalityProcessor) {
		if (player) {
			player.resetCalculatedBuffer();
			await player.applyModality('gain', processor);
			graph = await player.generateModalityGraph('gain');
		}
	}

	function updateFunction() {
		if (player) {
			try {
				const processor = compileExpression(functionExpression);
				setFunction(processor);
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

