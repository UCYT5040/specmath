<script lang="ts">
	import type { TrackInfo } from '$lib/tracks';
	import { AudioPlayer, type ModalityGraph } from '$lib/audio.svelte';
	import { onMount } from 'svelte';
	import Graph from './Graph.svelte';
	import { Parser } from 'expr-eval';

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

	async function setFunction(func: (x: number, t: number) => number) {
		if (player) {
            player.resetCalculatedBuffer();
			await player.applyModality('gain', func);
			graph = await player.generateModalityGraph('gain');
		}
	}

	function updateFunction() {
		if (player) {
			const expression = Parser.parse(functionExpression);
			const func = expression.toJSFunction('x,t');
			setFunction(func);
		}
	}
</script>

{#if graph}
	<Graph {graph} />
{/if}

<div><span>f(x,t)=</span><input type="text" bind:value={functionExpression} /></div>
<button onclick={updateFunction}>Update</button>

