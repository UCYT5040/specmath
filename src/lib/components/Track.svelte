<script lang="ts">
	import type { TrackInfo } from '$lib/tracks';
	import {
		AudioPlayer,
		applyPipelineToGraph,
		type ModalityGraph,
		audioModalities,
		type ModalityFunction
	} from '$lib/audio.svelte';
	import { onMount } from 'svelte';
	import Graph from './Graph.svelte';

	let { track }: { track: TrackInfo } = $props();

	let player: AudioPlayer | null = $state(null);
	let originalGraph: ModalityGraph | null = $state(null);
	let graph: ModalityGraph | null = $state(null);
	let errorMessage: string | null = $state(null);

	let funcs: ModalityFunction[] = $state([
		{ modality: 'gain', expression: 'x', enabled: true }
	]);

	onMount(() => {
		player = new AudioPlayer(track.path);
		(async () => {
			if (player) {
				originalGraph = await player.generateModalityGraph('gain', true);
				graph = originalGraph;
			}
		})();
	});

	function addFunction() {
		funcs.push({
			modality: 'gain',
			expression: 'x',
			enabled: true
		});
		updateFunctions();
	}

	function removeFunction(index: number) {
		funcs.splice(index, 1);
		updateFunctions();
	}

	function updateFunctions() {
		errorMessage = null;
		if (player && originalGraph) {
			try {
				graph = applyPipelineToGraph(originalGraph, funcs);
				player.setPipeline(funcs);
			} catch (err: unknown) {
				if (err instanceof Error) {
					errorMessage = err.message;
				} else {
					errorMessage = 'Error compiling expressions';
				}
				console.error('Invalid expression in pipeline:', err);
			}
		}
	}
</script>

<div>

	{#if graph}
		<div class="graph-wrapper">
			<Graph {graph} />
		</div>
	{/if}

	<div>
		<div>
			<span>Functions</span>
			<button onclick={addFunction}>+</button>
		</div>

		<div>
			{#each funcs as func, i (i)}
				<div class="func-row" class:func-disabled={func.enabled === false}>
					<span class="func-index">#{i + 1}</span>
					<label class="toggle-container" title="Enable / Disable">
						<input
							type="checkbox"
							bind:checked={func.enabled}
							onchange={updateFunctions}
						/>
					</label>

					<select
						class="func-select"
						bind:value={func.modality}
						onchange={updateFunctions}
					>
						{#each audioModalities as audioModality (audioModality)}
							<option value={audioModality}>{audioModality}</option>
						{/each}
					</select>

					<div class="input-group">
						<span class="input-prefix">f(x, t) =</span>
						<input
							type="text"
							class="func-input"
							bind:value={func.expression}
							oninput={updateFunctions}
							placeholder="e.g. x * sin(t * 2)"
						/>
					</div>

					<button
						class="btn-delete"
						onclick={() => removeFunction(i)}
						title="Remove function"
					>
						&times;
					</button>
				</div>
			{/each}
		</div>

		{#if errorMessage}
			<div class="error-banner">{errorMessage}</div>
		{/if}
	</div>

	<div>
		<button onclick={updateFunctions}>Update</button>
		{#if player}
			<button
				onclick={() => player?.toggle(false)}
			>
				{player.playing ? 'Pause' : 'Play Processed'}
			</button>
			<button
				onclick={() => player?.toggle(true)}
			>
				Play Original
			</button>
		{/if}
	</div>
</div>

