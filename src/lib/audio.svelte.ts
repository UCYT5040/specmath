import { resolveStemUrl } from './stem-url';
import { beginRender, cancelRender } from './audio-render';
import {
	activeSteps,
	audioModalities,
	beatAt,
	bitcrushSample,
	compileSampleFunction,
	hardClipSample,
	wavefoldSample,
	firstAudibleSample,
	matchingPrefix,
	stepSignature,
	type AudioModality,
	type ModalityFunction,
	type SampleProcessor,
	type StepCache
} from './audio-process';

export {
	audioModalities,
	compileSampleFunction,
	type AudioModality,
	type ModalityFunction,
	type SampleProcessor
};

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

		const res = await fetch(resolveStemUrl(path));
		if (!res.ok) {
			throw new Error(`Failed to fetch track "${path}": ${res.status} ${res.statusText}`);
		}
		const buffer = await res.arrayBuffer();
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

export const MAX_MODALITY_GRAPH_SAMPLES = 1000;

export interface ModalityGraph {
	points: Array<[number, number]>;
	duration: number;
}

/**
 * Applies a single modality function to a graph.
 */
export function applyModalityToGraph(
	originalGraph: ModalityGraph,
	modality: AudioModality,
	fn: SampleProcessor,
	bpm = 0
): ModalityGraph {
	switch (modality) {
		case 'gain': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const y = fn(x, t, beatAt(t, bpm));
					return [t, Number.isFinite(y) ? Math.abs(y) : 0];
				})
			};
		}
		case 'distortion': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const y = fn(x, t, beatAt(t, bpm));
					// Same waveshaper as playback. Non-finite results keep the source sample.
					return [t, Number.isFinite(y) ? Math.tanh(y) : x];
				})
			};
		}
		case 'pan': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const pRaw = fn(x, t, beatAt(t, bpm));
					const p = Number.isFinite(pRaw) ? Math.max(-1, Math.min(1, pRaw)) : 0;
					return [t, p];
				})
			};
		}
		case 'hardclip': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const y = hardClipSample(x, fn(x, t, beatAt(t, bpm)));
					return [t, Number.isFinite(y) ? y : 0];
				})
			};
		}
		case 'wavefold': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const y = wavefoldSample(x, fn(x, t, beatAt(t, bpm)));
					return [t, Number.isFinite(y) ? y : 0];
				})
			};
		}
		case 'bitcrush': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const y = bitcrushSample(x, fn(x, t, beatAt(t, bpm)));
					return [t, Number.isFinite(y) ? Math.abs(y) : 0];
				})
			};
		}
		case 'width': {
			return {
				duration: originalGraph.duration,
				points: originalGraph.points.map(([t, x]) => {
					const wRaw = fn(x, t, beatAt(t, bpm));
					return [t, Number.isFinite(wRaw) ? wRaw : 1];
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
	targetModality: AudioModality = 'gain',
	bpm = 0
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
			currentGraph = applyModalityToGraph(currentGraph, step.modality, fn, bpm);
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

function pipelineKey(steps: ModalityFunction[]): string {
	return JSON.stringify(steps.map((step) => [step.modality, step.expression]));
}

function copyChannels(buffer: AudioBuffer): Float32Array[] {
	return Array.from({ length: buffer.numberOfChannels }, (_, channel) => {
		const source = buffer.getChannelData(channel);
		const copy = new Float32Array(source.length);
		copy.set(source);
		return copy;
	});
}

interface ScheduledSpan {
	fileStart: number;
	contextStart: number;
	duration: number;
}

function audioBufferFromChannels(
	ctx: AudioContext,
	channels: Float32Array[],
	sampleRate: number,
	from = 0
): AudioBuffer {
	const length = channels[0].length - from;
	const buffer = ctx.createBuffer(channels.length, length, sampleRate);
	for (let channel = 0; channel < channels.length; channel++) {
		const samples = from === 0 ? channels[channel] : channels[channel].slice(from);
		buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, channel);
	}
	return buffer;
}

export class AudioPlayer {
	private path: string;
	private ready: Promise<void> | undefined = undefined;
	private skipSilence: boolean;
	public playing: boolean = $state(false);
	private calculatedBuffer: AudioBuffer | undefined = undefined;
	private sources: AudioBufferSourceNode[] = [];
	private scheduledSpans: ScheduledSpan[] = [];
	private baseGraphs: Partial<Record<AudioModality, ModalityGraph>> = {};
	private pipeline: ModalityFunction[] = [];
	private isDirty: boolean = false;
	private stepCaches: StepCache[] = [];
	private originalChannels: Float32Array[] | undefined = undefined;
	private sampleRate = 0;
	private playGeneration = 0;
	private jobId = 0;
	private nextStart: number | null = null;
	private heardAudio = false;
	private scheduled = 0;
	private ended = 0;
	private renderFinished = false;
	private bpm: number;

	constructor(path: string, bpm = 0, skipSilence: boolean = true) {
		this.path = path;
		this.bpm = Number.isFinite(bpm) ? bpm : 0;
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
		const generation = ++this.playGeneration;
		this.haltPlayback();

		const ctx = getAudioContext();
		if (ctx.state === 'suspended') {
			await ctx.resume();
		}
		await this.load();
		if (generation !== this.playGeneration) return;

		const steps = activeSteps(this.pipeline);
		if (useOriginal || steps.length === 0) {
			this.playBuffer(trackCache!.get(this.path), generation);
			return;
		}

		if (!this.isDirty && this.calculatedBuffer) {
			this.playBuffer(this.calculatedBuffer, generation);
			return;
		}

		this.rememberOriginal();
		const matched = matchingPrefix(steps, this.stepCaches, this.sampleRate);
		const input = matched === 0 ? this.originalChannels! : this.stepCaches[matched - 1].channels;
		const remaining = steps.slice(matched);
		this.stepCaches.length = matched;

		if (remaining.length === 0) {
			this.finishFromCache(generation);
			return;
		}

		this.heardAudio = false;
		this.nextStart = null;
		this.scheduled = 0;
		this.ended = 0;
		this.renderFinished = false;
		const playedKey = pipelineKey(steps);
		this.jobId = beginRender(input, this.sampleRate, remaining, this.bpm, {
			onChunk: (channels, start) => {
				if (generation !== this.playGeneration) return;
				this.scheduleChunk(channels, start, generation);
			},
			onDone: (intermediates) => {
				if (generation !== this.playGeneration) return;
				// An edit during playback keeps the running render, but must not cache it as current.
				if (pipelineKey(activeSteps(this.pipeline)) === playedKey) {
					this.storeRenderedSteps(remaining, intermediates);
				}
				this.renderFinished = true;
				this.finishIfIdle();
			},
			onError: (message) => {
				if (generation !== this.playGeneration) return;
				console.error(message);
				this.renderFinished = true;
				this.haltPlayback();
				this.playing = false;
			}
		});
	}

	stop() {
		this.playGeneration++;
		this.haltPlayback();
		this.playing = false;
	}

	toggle(useOriginal: boolean = false) {
		if (this.playing) {
			this.stop();
		} else {
			void this.play(useOriginal);
		}
	}

	resetCalculatedBuffer() {
		this.calculatedBuffer = undefined;
		this.isDirty = false;
		this.pipeline = [];
		this.stepCaches = [];
	}

	private rememberOriginal() {
		const buffer = trackCache!.get(this.path);
		if (!this.originalChannels || this.sampleRate !== buffer.sampleRate) {
			this.originalChannels = copyChannels(buffer);
			this.sampleRate = buffer.sampleRate;
		}
	}

	private finishFromCache(generation: number) {
		const channels = this.stepCaches[this.stepCaches.length - 1]?.channels;
		if (!channels) return;
		this.calculatedBuffer = audioBufferFromChannels(getAudioContext(), channels, this.sampleRate);
		this.isDirty = false;
		this.playBuffer(this.calculatedBuffer, generation);
	}

	private storeRenderedSteps(steps: ModalityFunction[], intermediates: Float32Array[][] | null) {
		if (!intermediates || intermediates.length !== steps.length) return;
		for (let i = 0; i < steps.length; i++) {
			this.stepCaches.push({
				signature: stepSignature(steps[i]),
				sampleRate: this.sampleRate,
				channels: intermediates[i]
			});
		}
		const channels = intermediates[intermediates.length - 1];
		this.calculatedBuffer = audioBufferFromChannels(getAudioContext(), channels, this.sampleRate);
		this.isDirty = false;
	}

	private playBuffer(buffer: AudioBuffer, generation: number) {
		this.scheduled = 0;
		this.ended = 0;
		this.renderFinished = true;
		const source = getAudioContext().createBufferSource();
		source.buffer = buffer;
		let offset = 0;
		if (this.skipSilence) {
			const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
				buffer.getChannelData(channel)
			);
			const sample = firstAudibleSample(channels);
			if (sample > 0) offset = sample / buffer.sampleRate;
		}
		this.startSource(source, generation, 0, offset, offset);
	}

	/** File time where the audible playback begins. */
	playbackStart(): number | null {
		if (!this.playing || this.scheduledSpans.length === 0) return null;
		return this.scheduledSpans[0].fileStart;
	}

	/** Seconds into the file currently coming out of the speakers. */
	playbackTime(): number | null {
		if (!this.playing || this.scheduledSpans.length === 0) return null;
		const now = getAudioContext().currentTime;
		let previous: ScheduledSpan | undefined;
		for (const span of this.scheduledSpans) {
			if (now < span.contextStart) {
				return previous ? previous.fileStart + previous.duration : span.fileStart;
			}
			if (now < span.contextStart + span.duration) {
				return span.fileStart + (now - span.contextStart);
			}
			previous = span;
		}
		const last = this.scheduledSpans[this.scheduledSpans.length - 1];
		return last.fileStart + last.duration;
	}

	private scheduleChunk(channels: Float32Array[], startSample: number, generation: number) {
		let from = 0;
		if (this.skipSilence && !this.heardAudio) {
			from = firstAudibleSample(channels);
			if (from === -1) return;
			this.heardAudio = true;
		}
		const buffer = audioBufferFromChannels(getAudioContext(), channels, this.sampleRate, from);
		const source = getAudioContext().createBufferSource();
		source.buffer = buffer;
		const fileStart = (startSample + from) / this.sampleRate;
		this.startSource(source, generation, getAudioContext().currentTime + 0.05, fileStart, 0);
	}

	private startSource(
		source: AudioBufferSourceNode,
		generation: number,
		earliestTime: number,
		fileStart = 0,
		bufferOffset = 0
	) {
		const ctx = getAudioContext();
		source.connect(ctx.destination);
		const when = this.nextStart === null ? Math.max(earliestTime, ctx.currentTime) : this.nextStart;
		const startAt = Math.max(when, ctx.currentTime);
		source.onended = () => {
			if (generation !== this.playGeneration) return;
			this.ended++;
			this.finishIfIdle();
		};
		const duration = Math.max(0, (source.buffer?.duration ?? 0) - bufferOffset);
		source.start(startAt, bufferOffset);
		this.nextStart = startAt + duration;
		this.scheduledSpans.push({ fileStart, contextStart: startAt, duration });
		this.sources.push(source);
		this.scheduled++;
		this.playing = true;
	}

	private finishIfIdle() {
		if (this.renderFinished && this.ended >= this.scheduled) {
			this.playing = false;
			this.sources = [];
		}
	}

	private haltPlayback() {
		if (this.jobId) {
			cancelRender(this.jobId);
			this.jobId = 0;
		}
		for (const source of this.sources) {
			source.onended = null;
			try {
				source.stop();
			} catch {
				// The source never started, or it already ended.
			}
			source.disconnect();
		}
		this.sources = [];
		this.scheduledSpans = [];
		this.nextStart = null;
		this.playing = false;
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
