<script lang="ts">
	import type { ModalityGraph } from '$lib/audio.svelte';

	let { graph }: { graph: ModalityGraph } = $props();

	let canvas: HTMLCanvasElement | undefined = $state(undefined);

	const height = 100; // Standard for all graphs

	const WIDTH_MULTIPLIER = 2;

	const width = $derived(graph.duration * WIDTH_MULTIPLIER);

	let yMin: number = $state(0);
	let zoom: number = $state(1);

	function clampYMin() {
		const minY = 0;
		const maxY = height * (zoom - 1);
		if (yMin < minY) {
			yMin = minY;
		}
		if (yMin > maxY) {
			yMin = maxY;
		}
	}

	function handleMouseWheel(event: WheelEvent) {
		const oldZoom = zoom;
		if (event.deltaY < 0) {
			zoom *= 1.1;
		} else {
			zoom /= 1.1;
		}
		if (zoom > 100) {
			zoom = 100;
		}
		if (zoom < 1) {
			zoom = 1;
		}

		// Zoom relative to the mouse cursor position
		const mouseY = event.offsetY;
		yMin = (height - mouseY + yMin) * (zoom / oldZoom) - (height - mouseY);
		clampYMin();

		event.preventDefault();
	}

	function handleMouseMove(event: MouseEvent) {
		if (!mouseDown) return;
		yMin += event.movementY;
		clampYMin();
	}

	let mouseDown: boolean = $state(false);

	const horizontalLineLevels = [
		{ minZoom: 1, lines: 4 },
		{ minZoom: 2, lines: 8 },
		{ minZoom: 4, lines: 16 },
		{ minZoom: 8, lines: 32 },
		{ minZoom: 16, lines: 64 },
		{ minZoom: 32, lines: 128 },
		{ minZoom: 64, lines: 256 },
	];

	function draw() {
		if (!canvas) return;
		const ctx = canvas.getContext('2d')!;
		ctx.clearRect(0, 0, width, height);

		ctx.beginPath();
		for (let i = 0; i < graph.points.length; i++) {
			const [x, y] = graph.points[i];
			const xScaled = x * WIDTH_MULTIPLIER;
			const yScaled = height - y * height * zoom + yMin;
			if (i === 0) {
				ctx.moveTo(xScaled, yScaled);
			} else {
				ctx.lineTo(xScaled, yScaled);
			}
		}
		ctx.stroke();

		// Find how many horizontal lines to draw (zoom must be >= minZoom)
		let lines = horizontalLineLevels[0].lines;
		for (const level of horizontalLineLevels) {
			if (zoom >= level.minZoom) {
				lines = level.lines;
			}
		}
		const lineStep = (height / lines) * zoom;
		const startK = Math.floor(yMin / lineStep);
		const endK = Math.ceil((height + yMin) / lineStep);

		ctx.beginPath();
		for (let k = startK; k <= endK; k++) {
			const y = height - k * lineStep + yMin;
			ctx.moveTo(0, y);
			ctx.lineTo(width, y);
		}
		ctx.stroke();

		// Draw small labels atop each line (omitting top line at value 1)
		ctx.font = '10px sans-serif';
		ctx.fillStyle = '#666';
		ctx.textBaseline = 'bottom';
		for (let k = startK; k <= endK; k++) {
			const value = k / lines;
			if (value < 0 || value >= 0.999) continue;
			const y = height - k * lineStep + yMin;
			if (y < 0 || y > height) continue;
			const text = Number(value.toFixed(4)).toString();
			ctx.fillText(text, 4, y - 1);
		}
	}

    $effect(draw);
</script>

<canvas
	bind:this={canvas}
	{width}
	{height}
	onmousedown={() => (mouseDown = true)}
	onmouseup={() => (mouseDown = false)}
	onmousemove={handleMouseMove}
	onwheel={handleMouseWheel}
    onmouseout={() => (mouseDown = false)}
    onblur={() => (mouseDown = false)}
></canvas>
