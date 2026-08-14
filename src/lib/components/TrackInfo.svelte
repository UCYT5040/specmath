<script lang="ts">
	import type { TrackInfo } from '$lib/tracks';
	import { AudioPlayer } from '$lib/audio.svelte';
	import { onMount } from 'svelte';

	let { track, onAdd }: { track: TrackInfo, onAdd: (trackInfo: TrackInfo) => void } = $props();

	let player: AudioPlayer | null = $state(null);

	onMount(() => {
		player = new AudioPlayer(track.path);
	});
</script>

<div class="track-info">
	<div class="track-details">
		<span class="track-type">{track.type}</span>
		<span class="track-name">{track.song}</span>
	</div>
	<div class="track-media">
		<span class="track-bpm">{track.bpm} BPM</span>
        <div class="track-actions">
            {#if player}
                {#if player.playing}
                    <button onclick={() => player?.stop()}>Pause</button>
                {:else}
                    <button onclick={() => player?.play()}>Play</button>
                {/if}
            {/if}
            <button onclick={() => onAdd(track)}>Add</button>
        </div>
	</div>
</div>

<style>
	.track-info {
		display: flex;
	}

	.track-details {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		align-items: start;
	}

	.track-media {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		align-items: end;
	}

	.track-type {
		font-size: 1.5em;
	}
</style>
