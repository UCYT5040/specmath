<script lang="ts">
	import type { ModalityGraph } from '$lib/audio.svelte';

	let { graph }: { graph: ModalityGraph } = $props();

	const height = 100; // Standard for all graphs
	const width = $derived(graph.duration);

	let window: {
		yMin: number;
		zoom: number;
	} = $state({ yMin: 0, zoom: 1 });

	// Generate polylines
	let lines = $derived.by(() => {
		const polyline = new Array(graph.points.length);
		for (let i = 0; i < graph.points.length; i++) {
			const [x, y] = graph.points[i];
			const yScaled = y * window.zoom + window.yMin;
			if (yScaled < 0 || yScaled > height) {
				continue;
			}
			polyline[i] = `${x} ${yScaled}`;
		}
		return polyline.join(', ');
	});

	function handleMouseWheel(event: WheelEvent) {
		if (event.deltaY < 0) {
			window.zoom *= 1.1;
		} else {
			window.zoom /= 1.1;
		}
		if (window.zoom > 100) {
			window.zoom = 100;
		}
		if (window.zoom < 0.01) {
			window.zoom = 0.01;
		}
		event.preventDefault();
	}

	function handleMouseMove(event: MouseEvent) {
		if (!mouseDown) return;
		window.yMin -= event.movementY;
	}

	let mouseDown: boolean = $state(false);
</script>

<svg
	role="presentation"
	{width}
	{height}
	onmousedown={() => (mouseDown = true)}
	onmouseup={() => (mouseDown = false)}
	onmousemove={handleMouseMove}
	onwheel={handleMouseWheel}
>
	<polyline points={lines} style="fill: none; stroke: #ff0000; stroke-width: 1;" />
</svg>
