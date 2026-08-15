import { Parser } from 'expr-eval';

let sharedAudioContext: AudioContext | undefined = undefined;

export function getAudioContext(): AudioContext {
	if (!sharedAudioContext) {
		sharedAudioContext = new AudioContext();
	}
	return sharedAudioContext;
}

class TrackCache {
	/** Maps path to audio buffer */
	private cache: Record<string, AudioBuffer> = {};

	async load(path: string) {
		if (this.cache[path]) return;

		const buffer = await fetch(path).then((res) => res.arrayBuffer());
		this.cache[path] = await getAudioContext().decodeAudioData(buffer);
	}

	get(path: string) {
		if (!this.cache[path]) {
			throw new Error(`Track not loaded: ${path}`);
		}
		return this.cache[path];
	}
}

export let trackCache: TrackCache | undefined = undefined;

export function initCache() {
	if (trackCache) return;
	trackCache = new TrackCache();
}

export type AudioModality = 'gain'; // TODO: Add more modalities

export const MAX_MODALITY_GRAPH_SAMPLES = 1000;

export interface ModalityGraph {
	points: Array<[number, number]>;
	duration: number;
}

export type BufferProcessor = (
	input: Float32Array,
	output: Float32Array,
	sampleRate: number
) => void;

export type SampleProcessor = (x: number, t: number) => number;

export type ModalityProcessor = BufferProcessor | SampleProcessor;

/**
 * Compiles a mathematical expression into a BufferProcessor.
 */
export function compileExpression(exprStr: string): BufferProcessor {
	const parser = new Parser();
	const parsed = parser.parse(exprStr);
	const jsFunc = parsed.toJSFunction('x,t');

	// Attempt inlined tight loop compilation
	try {
		const transformedExpr = exprStr.replace(/\^/g, '**');
		const mathProps = Object.getOwnPropertyNames(Math);
		const mathHeader = mathProps
			.map((prop) => `const ${prop} = Math.${prop};`)
			.join(' ');

		const loopBody = `
			${mathHeader}
			const len = input.length;
			const invSr = 1 / sampleRate;
			for (let i = 0; i < len; i++) {
				const x = input[i];
				const t = i * invSr;
				output[i] = ${transformedExpr};
			}
		`;

		const compiled = new Function('input', 'output', 'sampleRate', loopBody) as BufferProcessor;

		// Validation test with dummy data
		const testIn = new Float32Array([0.5, -0.5]);
		const testOut = new Float32Array(2);
		compiled(testIn, testOut, 44100);
		if (Number.isFinite(testOut[0])) {
			return compiled;
		}
	} catch {
		// Fallback to jsFunc loop if inlined compilation fails
	}

	return (input: Float32Array, output: Float32Array, sampleRate: number) => {
		const len = input.length;
		const invSr = 1 / sampleRate;
		for (let i = 0; i < len; i++) {
			output[i] = jsFunc(input[i], i * invSr);
		}
	};
}

/**
 * Compiles a mathematical expression into a SampleProcessor (x: number, t: number) => number.
 */
export function compileSampleFunction(exprStr: string): SampleProcessor {
	const parser = new Parser();
	const parsed = parser.parse(exprStr);
	return parsed.toJSFunction('x,t') as SampleProcessor;
}

/**
 * Applies a modality to the saved original graph (without having to recompute audio)
 */
export function applyModalityToGraph(
	originalGraph: ModalityGraph,
	modality: AudioModality,
	fn: SampleProcessor
): ModalityGraph {
	switch (modality) {
		case 'gain': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const y = fn(x, t);
					return [t, Number.isFinite(y) ? Math.abs(y) : 0];
				})
			};
		}
		default:
			throw new Error(`Unknown modality: ${modality}`);
	}
}

export class AudioPlayer {
	private path: string;
	private ready: Promise<void> | undefined = undefined;
	private skipSilence: boolean;
	public playing: boolean = $state(false);
	private calculatedBuffer: AudioBuffer | undefined = undefined;
	private currentSource: AudioBufferSourceNode | null = null;
	private baseGraphs: Partial<Record<AudioModality, ModalityGraph>> = {};
	private currentModality: AudioModality | null = null;
	private currentProcessor: ModalityProcessor | null = null;
	private isDirty: boolean = false;

	constructor(path: string, skipSilence: boolean = true) {
		this.path = path;
		this.skipSilence = skipSilence;
	}

	async load() {
		if (this.ready) return this.ready;
		this.ready = trackCache!.load(this.path);
		return this.ready;
	}

	setModality(modality: AudioModality, processor: ModalityProcessor) {
		this.currentModality = modality;
		this.currentProcessor = processor;
		this.isDirty = true;
		this.calculatedBuffer = undefined;
	}

	async play(useOriginal: boolean = false) {
		const ctx = getAudioContext();
		if (ctx.state === 'suspended') {
			await ctx.resume();
		}

		if (!this.ready) {
			await this.load();
		} else {
			await this.ready;
		}

		if (!useOriginal && this.isDirty && this.currentModality && this.currentProcessor) {
			await this.applyModality(this.currentModality, this.currentProcessor);
		}

		if (this.currentSource) {
			this.currentSource.stop();
			this.currentSource.disconnect();
			this.currentSource = null;
		}

		let buffer: AudioBuffer;
		if (useOriginal || !this.calculatedBuffer) {
			buffer = trackCache!.get(this.path);
		} else {
			buffer = this.calculatedBuffer;
		}

		const source = ctx.createBufferSource();
		source.buffer = buffer;

		let startOffset = 0;
		if (this.skipSilence) {
			const data = buffer.getChannelData(0);
			const sampleIndex = data.findIndex((sample) => Math.abs(sample) > 0.001);
			if (sampleIndex !== -1) {
				startOffset = sampleIndex / buffer.sampleRate;
			}
		}

		source.connect(ctx.destination);
		source.onended = () => {
			if (this.currentSource === source) {
				this.playing = false;
				this.currentSource = null;
			}
		};
		source.start(0, startOffset);
		this.currentSource = source;
		this.playing = true;
	}

	async stop() {
		if (this.currentSource) {
			this.currentSource.stop();
			this.currentSource.disconnect();
			this.currentSource = null;
		}
		this.playing = false;
	}

	toggle(useOriginal: boolean = false) {
		if (this.playing) {
			this.stop();
		} else {
			this.play(useOriginal);
		}
	}

	resetCalculatedBuffer() {
		this.calculatedBuffer = undefined;
		this.isDirty = false;
		this.currentModality = null;
		this.currentProcessor = null;
	}

	async applyModality(modality: AudioModality, processor: ModalityProcessor) {
		if (!this.ready) {
			await this.load();
		} else {
			await this.ready;
		}

		const buffer = trackCache!.get(this.path);
		const ctx = getAudioContext();

		switch (modality) {
			case 'gain': {
				const newBuffer = ctx.createBuffer(
					buffer.numberOfChannels,
					buffer.length,
					buffer.sampleRate
				);

				const isBufferProcessor = processor.length === 3;

				for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
					const data = buffer.getChannelData(channel);
					const newData = newBuffer.getChannelData(channel);
					if (isBufferProcessor) {
						(processor as BufferProcessor)(data, newData, buffer.sampleRate);
					} else {
						const sampleFn = processor as SampleProcessor;
						const len = data.length;
						const invSr = 1 / buffer.sampleRate;
						for (let i = 0; i < len; i++) {
							newData[i] = sampleFn(data[i], i * invSr);
						}
					}
				}
				this.calculatedBuffer = newBuffer;
				this.isDirty = false;
				break;
			}
			default:
				throw new Error(`Unknown modality: ${modality}`);
		}
	}

	async generateModalityGraph(modality: AudioModality, useOriginal: boolean = false): Promise<ModalityGraph> {
		if (useOriginal && this.baseGraphs[modality]) {
			return this.baseGraphs[modality]!;
		}

		if (!this.ready) {
			await this.load();
		} else {
			await this.ready;
		}

		let buffer: AudioBuffer;
		if (useOriginal || !this.calculatedBuffer) {
			buffer = trackCache!.get(this.path);
		} else {
			buffer = this.calculatedBuffer;
		}

		const data = buffer.getChannelData(0);
		const duration = buffer.duration;

		switch (modality) {
			case 'gain': {
				const graph: ModalityGraph = { points: [], duration: duration };
				const step = Math.max(1, Math.floor(buffer.length / MAX_MODALITY_GRAPH_SAMPLES));
				for (let i = 0; i < buffer.length; i += step) {
					let max = 0;
					const end = Math.min(i + step, buffer.length);
					for (let j = i; j < end; j++) {
						const sample = Math.abs(data[j]);
						if (sample > max) {
							max = sample;
						}
					}
					graph.points.push([i / buffer.sampleRate, max]);
				}
				if (useOriginal || !this.calculatedBuffer) {
					this.baseGraphs[modality] = graph;
				}
				return graph;
			}
			default:
				throw new Error(`Unknown modality: ${modality}`);
		}
	}
}
