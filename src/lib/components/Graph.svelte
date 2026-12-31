<script lang="ts">
	import type { AudioModality, ModalityGraph } from '#lib/audio.svelte.ts';

	let {
		graph,
		modality = 'gain',
		playhead = null
	}: { graph: ModalityGraph; modality?: AudioModality; playhead?: number | null } = $props();

	let canvas: HTMLCanvasElement | undefined = $state(undefined);

	const height = 100; // Plot area. The time axis sits in a band below it.
	const AXIS_BAND = 16;

	const WIDTH_MULTIPLIER = 2;

	const MODALITY_COLORS: Record<AudioModality, string> = {
		gain: '#ff0000',
		pan: '#00ff00',
		distortion: '#0000ff',
		hardclip: '#ff8800',
		wavefold: '#cc00cc',
		bitcrush: '#00cccc',
		width: '#cc9900'
	};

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
		{ minZoom: 64, lines: 256 }
	];

	// These draw a signed value around 0. The canvas zoom math is unipolar, so map
	// that value into 0..1 before drawing. Level graphs stay absolute envelopes.
	const bipolar = $derived(
		modality === 'pan' ||
			modality === 'distortion' ||
			modality === 'wavefold' ||
			modality === 'width'
	);

	const TIME_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

	function timeStep(): number {
		const minSpacing = 46;
		for (const step of TIME_STEPS) {
			if (step * WIDTH_MULTIPLIER >= minSpacing) return step;
		}
		return TIME_STEPS[TIME_STEPS.length - 1];
	}

	function formatTime(seconds: number): string {
		const whole = Math.max(0, Math.round(seconds));
		if (graph.duration < 60) return String(whole);
		const minutes = Math.floor(whole / 60);
		const secs = whole % 60;
		return `${minutes}:${secs.toString().padStart(2, '0')}`;
	}

	function toDisplay(value: number) {
		return bipolar ? (value + 1) / 2 : value;
	}

	function fromDisplay(display: number) {
		return bipolar ? display * 2 - 1 : display;
	}

	function draw() {
		if (!canvas) return;
		const ctx = canvas.getContext('2d')!;
		ctx.clearRect(0, 0, width, height + AXIS_BAND);
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, width, height);
		ctx.clip();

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
		const step = timeStep();

		ctx.beginPath();
		ctx.lineWidth = 1;
		ctx.strokeStyle = '#ddd';
		for (let k = startK; k <= endK; k++) {
			const y = height - k * lineStep + yMin;
			ctx.moveTo(0, y);
			ctx.lineTo(width, y);
		}
		for (let t = 0; t <= graph.duration; t += step) {
			const x = t * WIDTH_MULTIPLIER;
			if (x > width) break;
			ctx.moveTo(x + 0.5, 0);
			ctx.lineTo(x + 0.5, height);
		}
		ctx.stroke();

		if (bipolar) {
			const center = height - 0.5 * height * zoom + yMin;
			ctx.beginPath();
			ctx.strokeStyle = '#999';
			ctx.moveTo(0, center);
			ctx.lineTo(width, center);
			ctx.stroke();
		}

		ctx.font = '10px "Noto Serif", "Liberation Serif", Georgia, serif';
		ctx.fillStyle = '#666';
		ctx.textBaseline = 'bottom';
		for (let k = startK; k <= endK; k++) {
			const display = k / lines;
			if (display < 0 || display >= 0.999) continue;
			const y = height - k * lineStep + yMin;
			if (y < 0 || y > height) continue;
			const value = fromDisplay(display);
			const text = Number(value.toFixed(4)).toString();
			ctx.fillText(text, 4, y - 1);
		}

		ctx.beginPath();
		ctx.strokeStyle = MODALITY_COLORS[modality];
		ctx.lineWidth = 1.5;
		for (let i = 0; i < graph.points.length; i++) {
			const [x, y] = graph.points[i];
			const xScaled = x * WIDTH_MULTIPLIER;
			const yScaled = height - toDisplay(y) * height * zoom + yMin;
			if (i === 0) {
				ctx.moveTo(xScaled, yScaled);
			} else {
				ctx.lineTo(xScaled, yScaled);
			}
		}
		ctx.stroke();

		ctx.fillStyle = MODALITY_COLORS[modality];
		ctx.textBaseline = 'top';
		const labelWidth = ctx.measureText(modality).width;
		ctx.fillText(modality, Math.max(4, width - labelWidth - 4), 2);

		if (playhead != null && Number.isFinite(playhead)) {
			const x = Math.min(width, Math.max(0, playhead * WIDTH_MULTIPLIER));
			ctx.beginPath();
			ctx.strokeStyle = '#111';
			ctx.lineWidth = 1.5;
			ctx.moveTo(x, 0);
			ctx.lineTo(x, height);
			ctx.stroke();
		}
		ctx.restore();

		ctx.font = '10px "Noto Serif", "Liberation Serif", Georgia, serif';
		ctx.fillStyle = '#666';
		ctx.textBaseline = 'top';
		let labelRight = -Infinity;
		for (let t = 0; t <= graph.duration; t += step) {
			const x = t * WIDTH_MULTIPLIER;
			if (x > width) break;
			const text = formatTime(t);
			const textWidth = ctx.measureText(text).width;
			let textX = x - textWidth / 2;
			if (textX < 2) textX = 2;
			if (textX < labelRight + 4) continue;
			if (textX + textWidth > width - 2) continue;
			ctx.fillText(text, textX, height + 3);
			labelRight = textX + textWidth;
		}
	}

	$effect(draw);
</script>

<canvas
	bind:this={canvas}
	{width}
	height={height + AXIS_BAND}
	onmousedown={() => (mouseDown = true)}
	onmouseup={() => (mouseDown = false)}
	onmousemove={handleMouseMove}
	onwheel={handleMouseWheel}
	onmouseout={() => (mouseDown = false)}
	onblur={() => (mouseDown = false)}
></canvas>
