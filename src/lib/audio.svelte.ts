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

export const audioModalities = ['gain', 'pan', 'distortion'] as const;

export type AudioModality = (typeof audioModalities)[number];

export interface ModalityFunction {
	modality: AudioModality;
	expression: string;
	enabled?: boolean;
}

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
		const mathHeader = mathProps.map((prop) => `const ${prop} = Math.${prop};`).join(' ');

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
 * Applies a single modality function to a graph.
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
		case 'distortion': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const y = fn(x, t);
					// Same waveshaper as playback. Non-finite results keep the source sample.
					return [t, Number.isFinite(y) ? Math.tanh(y) : x];
				})
			};
		}
		case 'pan': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const pRaw = fn(x, t);
					const p = Number.isFinite(pRaw) ? Math.max(-1, Math.min(1, pRaw)) : 0;
					return [t, p];
				})
			};
		}
		default:
			throw new Error(`Modality graph transformation not supported for: ${modality}`);
	}
}

/**
 * Applies a pipeline of modality functions sequentially to an original graph for a specific target modality.
 */
export function applyPipelineToGraph(
	originalGraph: ModalityGraph,
	pipeline: ModalityFunction[],
	targetModality: AudioModality = 'gain'
): ModalityGraph {
	let currentGraph: ModalityGraph = {
		duration: originalGraph.duration,
		points: originalGraph.points.map(([t, x]) => [t, x])
	};

	for (const step of pipeline) {
		if (step.enabled === false || !step.expression.trim()) continue;
		if (step.modality !== targetModality) continue;
		try {
			const fn = compileSampleFunction(step.expression);
			currentGraph = applyModalityToGraph(currentGraph, step.modality, fn);
		} catch (err) {
			console.error(`Error applying function "${step.expression}" to graph:`, err);
		}
	}

	return currentGraph;
}

/**
 * Generates peak envelope graph from an AudioBuffer.
 */
export function generateGraphFromBuffer(
	buffer: AudioBuffer,
	maxSamples = MAX_MODALITY_GRAPH_SAMPLES
): ModalityGraph {
	const data = buffer.getChannelData(0);
	const duration = buffer.duration;
	const graph: ModalityGraph = { points: [], duration: duration };
	const step = Math.max(1, Math.floor(buffer.length / maxSamples));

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
	return graph;
}

export class AudioPlayer {
	private path: string;
	private ready: Promise<void> | undefined = undefined;
	private skipSilence: boolean;
	public playing: boolean = $state(false);
	private calculatedBuffer: AudioBuffer | undefined = undefined;
	private currentSource: AudioBufferSourceNode | null = null;
	private baseGraphs: Partial<Record<AudioModality, ModalityGraph>> = {};
	private pipeline: ModalityFunction[] = [];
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

	setPipeline(pipeline: ModalityFunction[]) {
		this.pipeline = pipeline.map((item) => ({ ...item }));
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

		if (!useOriginal && (this.isDirty || !this.calculatedBuffer) && this.pipeline.length > 0) {
			await this.applyPipeline();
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
		this.pipeline = [];
	}

	async applyPipeline(pipeline?: ModalityFunction[]): Promise<AudioBuffer> {
		if (pipeline) {
			this.pipeline = pipeline.map((item) => ({ ...item }));
		}

		if (!this.ready) {
			await this.load();
		} else {
			await this.ready;
		}

		const originalBuffer = trackCache!.get(this.path);
		const ctx = getAudioContext();

		let currentBuffer = originalBuffer;
		const activeSteps = this.pipeline.filter(
			(step) => step.enabled !== false && step.expression.trim().length > 0
		);

		for (const step of activeSteps) {
			currentBuffer = this.processBufferStep(ctx, currentBuffer, step);
		}

		this.calculatedBuffer = currentBuffer;
		this.isDirty = false;
		return this.calculatedBuffer;
	}

	private processBufferStep(
		ctx: AudioContext,
		inBuffer: AudioBuffer,
		step: ModalityFunction
	): AudioBuffer {
		const sampleRate = inBuffer.sampleRate;
		const len = inBuffer.length;
		const invSr = 1 / sampleRate;

		switch (step.modality) {
			case 'gain': {
				const processor = compileExpression(step.expression);
				const outBuffer = ctx.createBuffer(inBuffer.numberOfChannels, len, sampleRate);

				for (let ch = 0; ch < inBuffer.numberOfChannels; ch++) {
					const inData = inBuffer.getChannelData(ch);
					const outData = outBuffer.getChannelData(ch);
					processor(inData, outData, sampleRate);
				}
				return outBuffer;
			}

			case 'distortion': {
				const sampleFn = compileSampleFunction(step.expression);
				const outBuffer = ctx.createBuffer(inBuffer.numberOfChannels, len, sampleRate);

				for (let ch = 0; ch < inBuffer.numberOfChannels; ch++) {
					const inData = inBuffer.getChannelData(ch);
					const outData = outBuffer.getChannelData(ch);
					for (let i = 0; i < len; i++) {
						const y = sampleFn(inData[i], i * invSr);
						outData[i] = Number.isFinite(y) ? Math.tanh(y) : inData[i];
					}
				}
				return outBuffer;
			}

			case 'pan': {
				const sampleFn = compileSampleFunction(step.expression);
				// Always produce a 2-channel stereo buffer
				const outBuffer = ctx.createBuffer(2, len, sampleRate);
				const outL = outBuffer.getChannelData(0);
				const outR = outBuffer.getChannelData(1);

				const isStereo = inBuffer.numberOfChannels >= 2;
				const inL = inBuffer.getChannelData(0);
				const inR = isStereo ? inBuffer.getChannelData(1) : inL;

				for (let i = 0; i < len; i++) {
					const t = i * invSr;
					const xMono = isStereo ? 0.5 * (inL[i] + inR[i]) : inL[i];
					const pRaw = sampleFn(xMono, t);
					const p = Number.isFinite(pRaw) ? Math.max(-1, Math.min(1, pRaw)) : 0;

					const angle = ((p + 1) * Math.PI) / 4;
					const gainL = Math.cos(angle);
					const gainR = Math.sin(angle);

					outL[i] = inL[i] * gainL;
					outR[i] = inR[i] * gainR;
				}
				return outBuffer;
			}

			default:
				throw new Error(`Unknown modality: ${step.modality}`);
		}
	}

	async generateModalityGraph(
		modality: AudioModality = 'gain',
		useOriginal: boolean = false
	): Promise<ModalityGraph> {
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

		const graph = generateGraphFromBuffer(buffer);
		if (useOriginal || !this.calculatedBuffer) {
			this.baseGraphs[modality] = graph;
		}
		return graph;
	}
}
