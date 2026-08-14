<script lang="ts">
  import type { TrackInfo } from "$lib/tracks";

  let { track }: { track: TrackInfo } = $props();
</script>

<div class="track-info">
  <div class="track-details">
    <span class="track-type">{track.type}</span>
    <span class="track-name">{track.song}</span>
  </div>
  <div class="track-media">
    <span class="track-bpm">{track.bpm} BPM</span>
    <audio src={track.path} controls></audio>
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