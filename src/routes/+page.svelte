<script lang="ts">
    import { tracks } from "$lib/tracks";
    import TrackInfo from "$lib/components/TrackInfo.svelte";
</script>

<div>
    {#each tracks as track, i (i)}
        <TrackInfo {track} />
    {/each}
</div>