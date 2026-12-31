<script lang="ts">
	import type { TrackInfo } from '#lib/tracks.ts';
	import {
		AudioPlayer,
		applyPipelineToGraph,
		type ModalityGraph,
		audioModalities,
		type AudioModality,
		type ModalityFunction
	} from '#lib/audio.svelte.ts';
	import { onMount } from 'svelte';
	import Graph from './Graph.svelte';

	let {
		track,
		initialFuncs,
		registerPlayer,
		playlistPlayhead
	}: {
		track: TrackInfo;
		initialFuncs?: ModalityFunction[];
		registerPlayer?: (player: AudioPlayer) => (() => void) | void;
		playlistPlayhead?: () => number | null;
	} = $props();

	let player: AudioPlayer | null = $state(null);
	let originalGraph: ModalityGraph | null = $state(null);
	let graphs = $state<Partial<Record<AudioModality, ModalityGraph>>>({});
	let errorMessage: string | null = $state(null);

	// Copy once. Later edits belong to this track, and a new example remounts it.
	function startingFuncs(): ModalityFunction[] {
		const source = initialFuncs ?? [{ modality: 'gain', expression: 'x', enabled: true }];
		return source.map((step) => ({ ...step }));
	}

	let funcs: ModalityFunction[] = $state(startingFuncs());
	let playhead: number | null = $state(null);

	const visibleGraphs = $derived(
		audioModalities.flatMap((modality) => {
			const graph = graphs[modality];
			return graph ? [{ modality, graph }] : [];
		})
	);

	$effect(() => {
		const active = player;
		if (!active?.playing) {
			playhead = null;
			return;
		}
		let frame = 0;
		const tick = () => {
			if (!active.playing) {
				playhead = null;
			} else {
				playhead = playlistPlayhead?.() ?? active.playbackTime();
			}
			if (active.playing) frame = requestAnimationFrame(tick);
		};
		tick();
		return () => cancelAnimationFrame(frame);
	});

	onMount(() => {
		const created = new AudioPlayer(track.path, track.bpm);
		player = created;
		// A plain `x` stays off the processor so Play Processed still plays the file directly.
		const identity =
			funcs.length === 1 &&
			funcs[0].modality === 'gain' &&
			funcs[0].enabled !== false &&
			funcs[0].expression.trim() === 'x';
		if (!identity) created.setPipeline(funcs);
		const unregister = registerPlayer?.(created);
		let disposed = false;
		(async () => {
			originalGraph = await created.generateModalityGraph('gain', true);
			if (disposed) return;
			refreshGraphs();
		})();
		return () => {
			disposed = true;
			created.stop();
			unregister?.();
		};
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

	function pipelineHas(modality: AudioModality) {
		return funcs.some(
			(step) =>
				step.modality === modality && step.enabled !== false && step.expression.trim().length > 0
		);
	}

	function refreshGraphs() {
		if (!originalGraph) {
			graphs = {};
			return;
		}
		const next: Partial<Record<AudioModality, ModalityGraph>> = {
			gain: applyPipelineToGraph(originalGraph, funcs, 'gain', track.bpm)
		};
		for (const modality of audioModalities) {
			if (modality === 'gain' || !pipelineHas(modality)) continue;
			next[modality] = applyPipelineToGraph(originalGraph, funcs, modality, track.bpm);
		}
		graphs = next;
	}

	function updateFunctions() {
		errorMessage = null;
		if (player && originalGraph) {
			try {
				refreshGraphs();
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
	<div>{track.type} {track.song}</div>
	{#each visibleGraphs as item (item.modality)}
		<div class="graph-wrapper">
			<Graph graph={item.graph} modality={item.modality} {playhead} />
		</div>
	{/each}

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
						<input type="checkbox" bind:checked={func.enabled} onchange={updateFunctions} />
					</label>

					<select class="func-select" bind:value={func.modality} onchange={updateFunctions}>
						{#each audioModalities as audioModality (audioModality)}
							<option value={audioModality}>{audioModality}</option>
						{/each}
					</select>

					<div class="input-group">
						<span class="input-prefix">f(x, t, b) =</span>
						<input
							type="text"
							class="func-input"
							bind:value={func.expression}
							oninput={updateFunctions}
							placeholder="e.g. x * sin(b * 2 * PI)"
						/>
					</div>

					<button class="btn-delete" onclick={() => removeFunction(i)} title="Remove function">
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
			<button onclick={() => player?.toggle(false)}>
				{player.playing ? 'Pause' : 'Play Processed'}
			</button>
			<button onclick={() => player?.toggle(true)}> Play Original </button>
		{/if}
	</div>
</div>
